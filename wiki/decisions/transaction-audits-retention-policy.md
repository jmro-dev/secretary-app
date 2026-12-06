# Política de Retención de transaction_audits

## Decisión
Implementar un **evento MariaDB periódico** (ejecutado diariamente) que purgue automáticamente `transaction_audits` con más de 1 año de antigüedad.

## Contexto
- La tabla `transaction_audits` solo se llena mediante triggers (`trg_audit_transaction_insert/update/delete`).
- Crecimiento exponencial: ~2 registros por transacción, sin límite automático.
- 2026-12-05: 2 filas en dev; estimado 1-2k filas/ano en producción con CIMA Tandil activa.
- Sin retención automática, la tabla crecerá indefinidamente y afectará rendimiento de consultas de auditoría y backups.

## Alternativas Consideradas

| Opción | Pros | Contras |
|--------|------|---------|
| **Evento MariaDB (propuesta)** | No requiere código Node.js; ejecuta en el motor; bajo overhead | Ciertos entornos no permiten eventos |
| Job Node.js en scheduler | Control total y logs detallados | Necesita desarrollo adicional |
| Sin purga automática | Simplicidad | Riesgo de crecimiento ilimitado |

## Decisión Tomada
**Evento MariaDB con retención de 1 AÑO** (ajustable a 2 años por normativa médica local).

## Cómo Habilitar
```sql
SET GLOBAL event_scheduler = ON;
CREATE EVENT ev_purge_transaction_audits
ON SCHEDULE EVERY 1 DAY
STARTS CURRENT_TIMESTAMP + INTERVAL 1 HOUR
DO
  DELETE FROM transaction_audits
  WHERE changed_at < NOW() - INTERVAL 1 YEAR;
```

## Rollback
```sql
DROP EVENT ev_purge_transaction_audits;
```

## Fecha
2026-12-06 — Decisión tomada en auditoría RPi.