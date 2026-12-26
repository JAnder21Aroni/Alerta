# Desarrollo local

## Requisitos

Node.js 20 o 22 LTS y npm. Para probar alertas push se requiere un dispositivo físico, un proyecto EAS y credenciales Android/iOS de notificaciones; Expo Go/simuladores no garantizan recepción push.

## API y panel ADMIN

Desde la raíz del repositorio:

```powershell
npm install
Copy-Item .env.example apps/api/.env
```

Edita `apps/api/.env`: define `ADMIN_PHONE`, una contraseña ADMIN de al menos 12 caracteres y un `JWT_SECRET` aleatorio de 32 bytes o más. Por ejemplo, genera el secreto con:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Inicia la API en una terminal:

```powershell
npm run dev:api
```

En otra terminal inicia el panel: `npm run dev:admin`. Ábrelo en <http://localhost:5173>. El primer arranque crea el usuario ADMIN; la base SQLite persiste en `apps/api/data/alerta153.sqlite`.

Inicia sesión como ADMIN, crea una cuenta OFICIAL y una EFECTIVO, y entrega a cada titular su código temporal de activación. Los códigos se muestran una sola vez. La API devuelve `403` a cualquier ruta ADMIN si la sesión no tiene rol `ADMIN`.

## App Expo

Crea `apps/mobile/.env` copiando `apps/mobile/.env.example`. Cambia `EXPO_PUBLIC_API_URL` por la IP LAN de la computadora (por ejemplo `http://192.168.1.10:4000`) para que el teléfono alcance la API. En Android Emulator usa normalmente `http://10.0.2.2:4000`; en iOS Simulator, `http://localhost:4000`.

Para probar sin EAS, deja `EXPO_PUBLIC_EAS_PROJECT_ID` vacío: en desarrollo la app crea un token local único, que no se envía a Expo; las alertas en primer plano se prueban por Socket.IO. Para push real, vincula la app con EAS (`npx eas project:init` desde `apps/mobile`), define `EXPO_PUBLIC_EAS_PROJECT_ID` en `apps/mobile/.env` y configura las credenciales push del proyecto. Desde la raíz ejecuta `npm run dev:mobile` y escanea el QR con Expo Go SDK 58.

Activa EFECTIVO y OFICIAL en dos dispositivos. La cuenta OFICIAL emite desde Despacho; el personal confirma asistencia desde la pantalla crítica. Comprueba también el modo avión: la alerta queda en cola y se transmite al restaurar conexión. En el panel, la pestaña Bitácora recibe las alertas y confirmaciones en vivo.

## APK de prueba

El perfil `preview` de `apps/mobile/eas.json` genera un APK Android instalable y apunta a `http://192.168.0.101:4000`. Para compilarlo, inicia sesión en Expo, vincula el proyecto una sola vez y lanza el build desde `apps/mobile`:

```powershell
npx eas-cli login
npx eas-cli project:init
npx eas-cli build --platform android --profile preview
```

Descarga el APK desde el enlace que entrega EAS e instálalo en los dispositivos. Para que funcione, la PC debe mantener la API en ejecución y los móviles deben poder alcanzar su IP en la red local. Si la IP cambia, actualízala en `eas.json` y vuelve a generar el APK. Este APK de prueba usa el token push simulado de desarrollo y no recibe push en segundo plano.

## Comprobaciones

```powershell
npm run typecheck:shared
npm run build:api
npm run build:admin
npm run typecheck --workspace @alerta153/mobile
```

La entrega de push real depende de EAS/Firebase/APNs; el resto de flujos funciona contra la API local con SQLite.

## Riesgo antes de producción

`npm audit --omit=dev` reporta actualmente 9 hallazgos (6 moderados y 3 altos; ninguno crítico). Los altos restantes están en dependencias transitivas de parsers CSS e imágenes. Expo SDK 58, `expo-audio`, `query-string` 10 y Zod 4 ya están alineados; revisa de nuevo la auditoría antes de publicar en producción.
