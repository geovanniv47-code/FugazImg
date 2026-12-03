# FugazImg

**Versión 11.4 — Documentación técnica**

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

## Mantenimiento

Los recursos se organizan por responsabilidad. Los estilos comunes se encuentran en `css/base.css`, y los específicos de cada panel en sus respectivos archivos. Los módulos JavaScript conservan su orden de ejecución. Antes de publicar cambios, comprobar la interfaz en dispositivos móviles y de escritorio, la autenticación y las operaciones de archivos. Mantener los respaldos en ramas independientes y no incluir credenciales privadas en el repositorio.
