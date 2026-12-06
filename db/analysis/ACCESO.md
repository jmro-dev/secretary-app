# Acceso a la base de datos

> No versionar credenciales sensibles. Este archivo documenta el procedimiento de acceso.

## Acceso por SSH

### Servidor principal (Tailscale)
```bash
ssh cima-rpi
```

### Acceso público (fallback - pasa por fail2ban)
```bash
ssh cima-rpi-public
```

## MariaDB

### Conectar a contenedor
```bash
docker exec -it cimadb bash
# o directamente:
docker exec -it cimadb mariadb -u root -p clinical_management
```

### Credenciales
Las credenciales actuales de MariaDB están en:
- `docker exec cimadb cat /root/.mysql_root_pwd` (si existe)
- O en `/run/secrets/db_password` dentro del contenedor

## Scripts de auditoría

```bash
# Ejecutar todos los scripts de análisis
cd /home/jmro/Documentos/Development/secretary-app

# Conteos de filas
docker exec cimadb mariadb -u root -p clinical_management < db/analysis/queries/01-conteos.sql

# Integridad referencial
docker exec cimadb mariadb -u root -p clinical_management < db/analysis/queries/02-integridad.sql

# Más integridad
docker exec cimadb mariadb -u root -p clinical_management < db/analysis/queries/03-integridad-resto.sql

# Estructura
docker exec cimadb mariadb -u root -p clinical_management < db/analysis/queries/04-estructura.sql

# Detalles
docker exec cimadb mariadb -u root -p clinical_management < db/analysis/queries/05-detalles.sql

# Slots de turnos
docker exec cimadb mariadb -u root -p clinical_management < db/analysis/queries/06-detalles-slots.sql
```

## Pasos siguientes para completar auditoría

1. Ejecutar scripts de integridad arriba
2. Copiar resultados a `db/analysis/hallazgos.md` reemplazando los estados `PENDIENTE`
3. Verificar que triggers/auditoría estén activos
4. Confirmar índices críticos existen
5. Identificar huérfanos y duplicados

---

⚠️  **Importante**: Los dumps y backups **no se versionan** contienen PII.