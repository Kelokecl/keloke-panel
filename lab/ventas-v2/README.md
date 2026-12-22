# Keloke.cl · Agente de ventas para WhatsApp

Prototipo aislado del 22 de diciembre de 2026. La rama incluye la política de respuesta, una herramienta local para integrarla y las pruebas. La función activa de Supabase sigue en v125. Ninguno de estos archivos configura un despliegue, carga secretos, cambia pedidos ni envía mensajes por sí solo.

## Pruebas reproducibles

Con Node 24, desde este directorio, sin instalar paquetes ni configurar claves, ejecuta

```sh
node check.mjs
```

Para contrastar con el código de producción, usa una copia local autorizada del archivo original de whatsapp-send v125, guardada fuera del repositorio. El ensamblador verifica el SHA-256 antes de hacer cambios y rechaza sobrescribir una salida existente.

```sh
node check.mjs /ruta/privada/v125.ts
node build.mjs /ruta/privada/v125.ts /ruta/privada/candidato.mts
node --check /ruta/privada/candidato.mts
```

El segundo comando solo genera un archivo local. La verificación de sintaxis de Node no comprueba los tipos, las importaciones remotas ni la ejecución bajo Deno.

## Resultado del laboratorio

| Prueba | Resultado |
|---|---|
| Casos individuales con catálogo simulado | 150 de 150 |
| Conversaciones encadenadas de 3 o 4 turnos | 100 de 100 |
| Respuestas del flujo anterior con la alternativa apagada | 150 de 150 idénticas |
| Respuestas a clientes con solo la vista previa habilitada | 150 de 150 idénticas al flujo anterior |
| Adaptador activado en memoria | 150 de 150 idénticas a la política nueva |
| Selecciones fuera de rango, repetidas o malformadas del modelo simulado | Derivadas al equipo |

Las 100 conversaciones combinan cinco productos, cinco consultas iniciales y cuatro secuencias de seguimiento. Hay además un recorrido de cinco turnos con objeción de precio y una falla al pagar. El catálogo de prueba contiene productos y variantes de ejemplo. Los precios de prueba no son cotizaciones vigentes.

Las reglas de v125 sin clave de IA resolvieron 72 de los 150 casos según los mismos criterios. En esa prueba se forzó el mecanismo de respaldo. Los demás casos incluyen derivaciones que en vivo podría resolver el modelo. La diferencia no mide la calidad de GPT-5.4 mini en producción ni un aumento de ventas. El tiempo de ejecución que imprime la prueba excluye red, cola, Shopify, inferencia y entrega.

## Decisiones y límites

- La consulta al catálogo reutiliza la lectura pública de Shopify de v125. Al reanudar un diálogo, vuelve a verificar el producto. Solo arma enlaces a fichas del catálogo de Keloke. El inventario puede cambiar antes del pago.
- Las reglas locales usan el umbral de $19.990 CLP para despacho estándar gratis en Chile y $4.000 bajo ese monto. Los plazos se cuentan desde el pago. Volver a verificar estas reglas y los medios de pago antes de cualquier piloto.
- Se usan los turnos recientes entregados por v125, sin crear memoria persistente. Las referencias de anuncios y citas sirven como pistas. Las preguntas de soporte, pago fallido o variantes sin confirmar pasan a una persona. El flujo externo conserva la deduplicación y el control de atención humana.
- Las alternativas más económicas consideran el despacho de una unidad. El pack con papel se ofrece ante una consulta por complementos de la impresora correspondiente. No se aplica orden por rentabilidad sin costos validados.
- El modelo opcional solo sugiere hasta dos índices de productos para ideas abiertas. Recibe categorías permitidas y títulos públicos. El agente ignora texto libre del modelo. Las consultas ambiguas pueden requerir aclaración o intervención humana. Falta medir cuántas consultas válidas se derivarían de más.
- El catálogo heredado lee hasta 150 productos. El selector opcional considera hasta 80 opciones elegibles. Falta validar cobertura, nombres, colores y variantes contra el catálogo vigente.
- Las pruebas sustituyen el catálogo y el modelo. No ejercitan webhook, colas, autenticación, pedidos, cobro ni entrega de mensajes. El control sales_check conserva la ruta original y por sí solo no valida el candidato.

## Comparación antes de habilitar

El adaptador integrado usa KELOKE_VENTAS_V2. Por defecto, con off o un valor desconocido conserva el agente anterior. En preview solo la operación administrativa de vista previa utiliza el candidato. El valor enabled cambiaría la ruta de respuesta real y no se ha configurado. Para volver al comportamiento anterior basta restaurar off en una versión integrada. Conservar también la copia verificada de v125.

En un entorno aislado, validar tipos y permisos con Deno, catálogo real de solo lectura, aislamiento de WhatsApp y derivación. Comparar el asistente actual con el candidato usando los mismos diálogos sintéticos y condiciones de catálogo. Para ideas abiertas, KELOKE_PREVIEW_MODEL permite comparar gpt-5.4-mini con gpt-5.4 exclusivamente en vista previa. La inferencia real puede generar cargos y se dejó pendiente. Registrar solo agregados de aciertos, derivaciones innecesarias, tiempo mediano, percentil 95 y costo por consulta resuelta. Frenar ante cualquier enlace incorrecto, dato de compra inventado o falla de derivación. Revisar calidad en español chileno antes de plantear un cambio en producción.
