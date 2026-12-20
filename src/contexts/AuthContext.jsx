// src/contexts/AuthContext.jsx
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { supabase } from "../lib/supabase";
import { subscribeProfileAuth } from "../lib/authProfileListener";

const AuthContext = createContext(null);
export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
};

// Timeout helper (evita requests colgadas)
function withTimeout(promise, ms, label = "operation") {
  let t;
  const timeoutPromise = new Promise((_, reject) => {
    t = setTimeout(() => reject(new Error(`Timeout: ${label}`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(t));
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null); // perfil desde public.users
  const [loading, setLoading] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [profileError, setProfileError] = useState(null);

  // Guards anti-race
  const mountedRef = useRef(false);
  const [attempt, retry] = useState(0);
  const signingOutRef = useRef(false);

  // ✅ Lee SOLO columnas existentes en public.users
  const fetchUserData = useCallback(async (email) => {
    try {
      if (!email) return null;

      const q = supabase
        .from("users")
        .select("id,email,role,is_active,created_at")
        .eq("email", email)
        .eq("is_active", true)
        .maybeSingle();

      // Importante: timeout para evitar cuelgue infinito
      const { data, error } = await withTimeout(q, 8000, "fetchUserData(public.users)");

      if (error) {
        console.error("❌ Error fetching user data:", error);
        throw error;
      }
      return data || null;
    } catch (err) {
      console.error("❌ Exception in fetchUserData:", err);
      throw err;
    }
  }, []);

  // SignOut seguro (evita loops y deja estado consistente)
  const safeSignOut = useCallback(async () => {
    try {
      if (signingOutRef.current) return;
      signingOutRef.current = true;

      if (typeof window !== 'undefined' && window.KelokeAndroid?.postMessage) {
        const tasks = [];
        window.dispatchEvent(new CustomEvent('keloke-before-sign-out', {
          detail: { waitUntil: task => tasks.push(task) }
        }));
        window.KelokeAndroid.postMessage('disable-notifications');
        await withTimeout(Promise.allSettled(tasks), 2000, 'keloke native logout').catch(() => {});
      }
      await withTimeout(supabase.auth.signOut(), 8000, "supabase.auth.signOut");

      if (mountedRef.current) setUser(null);
    } catch (err) {
      console.error("❌ safeSignOut error:", err);
      // aunque falle, deja el estado local consistente
      if (mountedRef.current) setUser(null);
    } finally {
      signingOutRef.current = false;
    }
  }, []);

  // Only mount private routes after the current session and active profile agree.
  useEffect(() => {
    mountedRef.current=true;
    let active=true, timer;
    const wait=ms=>new Promise(resolve=>{timer=setTimeout(resolve,ms)});
    async function boot(){
      setProfileError(null);
      setLoading(true);
      for(let n=0;n<3 && active;n++){
        try{
          const {data,error}=await withTimeout(supabase.auth.getSession(),12000,"session");
          if(!active)return;
          if(error)throw error;
          const account=data?.session?.user;
          if(!account?.email){setUser(null);break}
          const profile=await fetchUserData(account.email);
          if(!active)return;
          const current=await withTimeout(supabase.auth.getSession(),12000,"session confirmation");
          if(!active)return;
          if(current.error || current.data?.session?.user?.id!==account.id)throw new Error("Session changed");
          if(!profile){await safeSignOut();break}
          setUser(profile);
          break;
        }catch(error){
          if(!active)return;
          if(n<2){await wait(n===0?450:1450);continue}
          console.warn("Profile startup",error?.code||error?.name);
          setProfileError(navigator.onLine===false?"Sin conexión. Volveremos a intentar cuando recuperes la señal.":"No pudimos verificar tu cuenta. Volveremos a intentarlo automáticamente.");
        }
      }
      if(active){setLoading(false);setInitialized(true)}
    }
    void boot();
    return ()=>{active=false;mountedRef.current=false;clearTimeout(timer)};
  },[attempt,fetchUserData,safeSignOut]);

  const reconnect=useCallback(()=>{setInitialized(false);setProfileError(null);setLoading(true);retry(x=>x+1)},[]);
  useEffect(()=>{
    if(!profileError||user||loading)return;
    const wake=()=>{if(!document.hidden&&navigator.onLine!==false)reconnect()};
    const timer=setInterval(wake,30000);
    window.addEventListener('online',wake);
    document.addEventListener('visibilitychange',wake);
    return ()=>{clearInterval(timer);window.removeEventListener('online',wake);document.removeEventListener('visibilitychange',wake)};
  },[profileError,user,loading,reconnect]);

  // ✅ listener auth (después de init)
  useEffect(() => {
    if (!initialized) return;

    return subscribeProfileAuth(supabase.auth, {
      fetchProfile: fetchUserData,
      setProfile: profile=>{setProfileError(null);setUser(profile)},
      signOut: safeSignOut,
      onError: (err) => console.error("[AUTH LISTENER]", err),
    });
  }, [initialized, fetchUserData, safeSignOut]);

  async function signIn(email, password) {
    let timeoutId;
    try {
      setLoading(true);

      timeoutId = setTimeout(() => {
        console.warn("⚠️ [SIGNIN] timeout -> forcing loading=false");
        if (mountedRef.current) setLoading(false);
      }, 15000);

      const signInPromise = supabase.auth.signInWithPassword({ email, password });
      const { error } = await withTimeout(signInPromise, 12000, "supabase.auth.signInWithPassword");
      if (error) throw error;

      const profile = await fetchUserData(email);

      if (timeoutId) clearTimeout(timeoutId);

      if (!profile) {
        await safeSignOut();
        if (mountedRef.current) setLoading(false);
        return { success: false, error: "Usuario no encontrado o inactivo" };
      }

      if (mountedRef.current) {
        setUser(profile);
        setLoading(false);
      }
      return { success: true };
    } catch (err) {
      if (timeoutId) clearTimeout(timeoutId);
      if (mountedRef.current) setLoading(false);
      return { success: false, error: err?.message || "Error de login" };
    }
  }

  async function signOut() {
    try {
      setLoading(true);
      await safeSignOut();
      if (mountedRef.current) {
        setUser(null);
        setLoading(false);
      }
      return { success: true };
    } catch (err) {
      if (mountedRef.current) setLoading(false);
      return { success: false, error: err?.message || "Error al cerrar sesión" };
    }
  }

  const value = useMemo(() => ({ user, loading, signIn, signOut }), [user, loading]);

  if (profileError && !user && !loading) return <main role="alert" className="min-h-screen flex flex-col items-center justify-center gap-5 p-8 bg-[#0b1014] text-white"><h1 className="text-xl font-semibold">Reconectando con Keloke</h1><p>{profileError}</p><button className="rounded-xl bg-emerald-700 text-white px-6 py-3" onClick={reconnect}>Reintentar conexión</button></main>;

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

