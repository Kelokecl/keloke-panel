import {supabase} from '../../lib/supabase';
export function withProfile(contact,row){
  if(!row)return contact;
  return {...contact,original_name:contact.original_name||contact.contact_name,contact_name:row.display_name,profile_picture_url:row.photo||null,saved:true,marketing:row.marketing};
}
export async function profiles(phones,signal){
  if(!phones.length)return new Map();
  const {data,error}=await supabase.from('keloke_address_book').select('phone_number,display_name,photo,marketing').in('phone_number',phones).abortSignal(signal);
  if(error)throw error;
  return new Map(data.map(r=>[r.phone_number,r]));
}
