# Secretary App 🩺💼

Una solución integral para la gestión de consultorios médicos, diseñada para optimizar la agenda, la comunicación con pacientes y la administración financiera.

---

## 🚀 Características Principales

- **Gestión de Turnos**: Agenda inteligente con estados dinámicos (completado, pendiente, ausente, etc.).
- **Comunicación vía WhatsApp**: Integración directa para envío de recordatorios y mensajería en vivo.
- **Ficha del Paciente**: Historial médico completo, recetas crónicas y gestión de documentos.
- **Administración Financiera**: Control de caja, gestión de deudas de pacientes e instituciones, y reportes de facturación.
- **Arquitectura Premium**: Interfaz moderna basada en *Atomic Design* y *Bento Box UI*.
- **Internacionalización**: Soporte nativo para múltiples idiomas (i18n).

---

## 🛠️ Tecnologías

*   **Frontend Web**: React 19 (Vite), Vanilla CSS (BEM), Context API, React Router.
*   **Mobile Companion**: React Native (Expo SDK 57), Expo Router, TypeScript.
*   **Backend**: Node.js + Express v5, Knex (MySQL / MariaDB).
*   **WhatsApp Bridge**: Go 1.25 (whatsmeow, SQLite).
*   **Desktop**: Tauri 2 + React 19 + TypeScript (`apps/desk`).

---

## 🗂️ Estructura del monorepo

```
apps/                # Clientes
  web/               # React web
  mobile/            # Expo / React Native
  desk/              # Tauri (app de escritorio)
services/            # Deployables de backend
  api/               # Express + Knex
  ai/                # Microservicio de IA
  whatsapp-bridge/   # Bridge Go
packages/
  contracts/         # openapi.yaml + tipos compartidos
db/                  # Schema, migraciones, seeds y análisis
infra/               # Compose (infra/compose) y documentación de despliegue
docs/                # Arquitectura y guías
```

---

## 📖 Documentación y Guías

Toda la documentación detallada del proyecto se encuentra organizada dentro de la carpeta `docs/` y en cada módulo:

*   [**Arquitectura y Estándares de Código**](docs/ARQUITECTURA.md): Reglas de oro del repositorio, Atomic Design, CSS Modules, BEM y patrones del backend.
*   [**Guía de Configuración General**](docs/GUIA_CONFIGURACION_GENERAL.md): Pasos para la instalación inicial, variables de entorno (.env) y comandos de ejecución.
*   [**Despliegue en Raspberry Pi**](docs/DESPLIEGUE_RPI.md): Configuración de los stacks de desarrollo y producción, incluida la conexión v2 con la base legacy.
*   [**Respaldos y restore**](docs/BACKUPS.md): Backup diario cifrado, retención, claves y restore de prueba.
*   [**App Móvil (Expo & React Native)**](apps/mobile/README.md): Arquitectura Feature-Driven, ruteo con Expo Router y puesta en marcha de la app móvil.
*   [**Base de Datos**](db/README.md): Esquema, migraciones, seeds y análisis de la BBDD.
*   [**Contratos**](packages/contracts/README.md): Contratos compartidos entre clientes y servicios.

---

## 📦 Inicio Rápido

1.  **Setup e Instalación Inicial**:
    ```bash
    pnpm run setup
    ```
    *Verifica herramientas, genera `.env`, levanta MariaDB con Docker, compila el WhatsApp Bridge, descarga el modelo de IA (`qwen2.5-coder:3b`) y te consulta si querés cargar datos de prueba (seeds) o dejar la instalación limpia.*

    *Flags disponibles:*
    * `pnpm run setup -- --seed` (carga automática de datos demo/seeds)
    * `pnpm run setup -- --no-seed` (instalación limpia para producción)

2.  **Ejecutar en desarrollo**:
    *   Cliente Web + Servidor: `pnpm dev`
    *   App Móvil: `cd apps/mobile && npm run dev` (o `npm run web`)
    *   App de Escritorio (Tauri): `cd apps/desk && npm run tauri dev`

---
Desarrollado con ❤️ para profesionales de la salud.

## 📄 Licencia

Este proyecto está bajo la licencia **GNU Affero General Public License v3.0 (AGPLv3)**.

Copyright (c) 2026 **Juan Marcelo Rodríguez** ([@jmrodev](https://github.com/jmrodev)). Todos los derechos reservados.
