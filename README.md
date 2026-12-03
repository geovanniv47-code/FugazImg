# FugazImg — By GisseleGeo

**V11.4 CLEAN — Entrega escolar (candidata de revisión)**

Aplicación web para crear álbumes privados temporales, subir imágenes, vídeos y documentos y compartirlos mediante un enlace. [Aplicación publicada](https://fugazimg-bygg.netlify.app).

## Organización del proyecto

| Archivo o carpeta | Responsabilidad |
| --- | --- |
| index.html | Estructura del panel de usuario |
| admin.html | Estructura del panel administrativo |
| login.html | Acceso, registro y recuperación |
| css/base.css | Reglas comunes, componentes y diseño adaptable |
| css/usuario.css | Estilos y animaciones del usuario |
| css/admin.css | Estilos y animaciones de administración |
| css/login.css | Estilos de autenticación |
| js/usuario/ y js/admin/ | Sesión, estado, operaciones, tiempo, interfaz e inicio |
| js/login/login.js | Autenticación y CAPTCHA |
| js/backend.js | Integración con Supabase, almacenamiento y operaciones remotas |
| privacidad.html y terminos.html | Información legal |

## Funcionamiento

1. El usuario inicia sesión y crea un álbum.
2. Sube archivos permitidos; el cliente aplica comprobaciones iniciales de tipo y tamaño y el servidor aplica sus restricciones.
3. Al compartir se genera un enlace temporal. Supabase gestiona la expiración y limpieza.
4. El administrador tiene controles independientes sujetos a permisos del servidor.

## Tecnologías y ejecución

HTML, CSS, JavaScript, Supabase (autenticación, PostgreSQL y almacenamiento), Cloudflare Turnstile y Netlify. No requiere compilación. Servir la raíz mediante HTTP o HTTPS. La autenticación requiere un origen autorizado en Supabase y los proveedores. No publicar claves privadas ni secretos. El cliente utiliza una clave pública; las políticas de acceso deben mantenerse activas.

## Alcance de la limpieza

Se separan los recursos, se eliminan reglas CSS idénticas repetidas conservando el orden de las restantes y se mantiene la lógica JavaScript original. Se conservan las reglas que se complementan o dependen de la cascada. No se modifican datos ni configuración del servidor. La validación visual y funcional en navegador es necesaria antes de publicar esta rama en producción. El respaldo V11.3.2 permanece separado.
