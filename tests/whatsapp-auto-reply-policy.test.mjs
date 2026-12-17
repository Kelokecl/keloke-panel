import test from 'node:test';
import assert from 'node:assert/strict';
import { needsManualReview } from '../src/supabase/functions/whatsapp-webhook/auto-reply-policy.mjs';

for (const [type, message, manual] of [
  ['text', '¿Tienen en stock el monitor que solicité?', true],
  ['text', 'Quiero el monitor no más ¿Cuántos tienen?', true],
  ['text', '¿Cuántas unidades les quedan?', true],
  ['text', '¿Está disponible?', true],
  ['text', 'Hola, busco un monitor de 34 pulgadas', false],
  ['text', 'Mi presupuesto es 30 lucas', false],
  ['interactive', '[interactive] Seleccionar', false],
  ['interactive', '[interactive]', true],
  ['button', '[button]', true],
  ['unsupported', '[unsupported]', true],
  ['audio', '[audio]', true],
  ['image', '¿Qué modelo es?', true],
  ['text', '', true],
]) {
  test(type + ': ' + message, () => assert.equal(needsManualReview(type, message), manual));
}
