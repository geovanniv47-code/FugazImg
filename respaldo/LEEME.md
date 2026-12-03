# FugazImg V11.3 ESTABLE

Código original: commit 77ce6330305ac3adfac69484e85329f92fae06ee. Esta rama es exclusivamente de respaldo; no desplegarla sobre producción.

## Restauración
1. Crear un proyecto de prueba y revisar las 14 migraciones de migraciones.sql en orden. No ejecutar todo sobre producción ni asumir que son idempotentes.
2. Configurar Supabase Auth, Google OAuth, Turnstile y sus secretos manualmente. No se exportaron credenciales, cuentas, archivos multimedia, registros de visitas, preferencias individuales ni aceptaciones legales.
3. Desplegar las dos funciones Edge de respaldo/supabase/functions con verify_jwt=false (cada función aplica sus controles internos). El token de limpieza debe generarse en Vault según la migración, no copiarse de producción.
4. Revisar configuracion.sql, reemplazar el identificador de proyecto y restaurar las tareas cron y los contadores con un mínimo de 3 imágenes y 2 vídeos (actualizar a cifras más recientes si se restaura posteriormente).
5. Actualizar URL y clave publicable de Supabase y clave pública de Turnstile en el frontend. Restablecer el rol administrativo por procedimiento seguro, sin publicar IDs ni datos personales. Restaurar los datos legales autorizados antes de lanzar.
6. Probar acceso, RLS, cargas, limpieza, CAPTCHA y expiración antes de usar públicamente.

No es un volcado completo de producción ni una restauración ensayada. Las claves secretas y configuración Auth se conservan por separado; correo SMTP permanece aplazado.
