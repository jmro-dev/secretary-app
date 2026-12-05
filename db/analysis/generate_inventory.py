#!/usr/bin/env python3
"""Genera un inventario de solo lectura del esquema MariaDB.

Uso:
    python3 db/analysis/generate_inventory.py \
        db/schema/01-schema.sql \
        services/api \
        db/analysis/inventario.md

No se conecta a ninguna base: parsea el dump SQL (incluidos los comentarios
versionados /*!50001 ... */ de MariaDB) y cuenta referencias en el backend.
El conteo de referencias es una señal, no una prueba.
"""

from __future__ import annotations

import re
import sys
from collections import Counter
from pathlib import Path

CREATE_RE = re.compile(
    r"^CREATE TABLE (?:IF NOT EXISTS )?`([^`]+)` \((.*?)^\) ENGINE",
    re.S | re.M,
)
COLUMN_RE = re.compile(r"^  `([^`]+)`\s+(.+?),?\s*$")
PK_RE = re.compile(r"^\s*PRIMARY KEY \(([^)]*)\)", re.M)
UNIQUE_RE = re.compile(r"^\s*UNIQUE KEY `([^`]+)` \(([^)]*)\)", re.M)
FK_RE = re.compile(
    r"CONSTRAINT `([^`]+)` FOREIGN KEY \(([^)]*)\) "
    r"REFERENCES `([^`]+)` \(([^)]*)\)"
)
VIEW_RE = re.compile(
    r"(?:/\*!50001 (?:CREATE )?VIEW|^CREATE(?: OR REPLACE)?"
    r"(?: ALGORITHM=\S+)?(?: DEFINER=\S+)? VIEW) `([^`]+)`",
    re.M,
)
TRIGGER_RE = re.compile(
    r"(?:/\*!50003 TRIGGER|^CREATE(?:\s+DEFINER=\S+)?\s+TRIGGER) `?([^`\s]+)`?",
    re.M,
)
PROC_RE = re.compile(r"PROCEDURE `([^`]+)`", re.M)
FUNC_RE = re.compile(r"FUNCTION `([^`]+)`", re.M)

SKIP_PREFIXES = ("PRIMARY ", "UNIQUE ", "KEY ", "CONSTRAINT ", "FULLTEXT ", "SPATIAL ")


def clean_cols(raw: str) -> str:
    return ", ".join(part.strip().strip("`") for part in raw.split(",") if part.strip())


def uniq(values: list[str]) -> list[str]:
    return sorted({v for v in values if v})


def parse_schema(path: Path):
    text = path.read_text(encoding="utf-8", errors="replace")
    tables = []
    for name, body in CREATE_RE.findall(text):
        columns = []
        inline_pks = []
        for line in body.splitlines():
            if line.strip().startswith(SKIP_PREFIXES):
                continue
            match = COLUMN_RE.match(line)
            if match:
                definition = match.group(2).rstrip(",")
                columns.append((match.group(1), definition))
                if "PRIMARY KEY" in definition.upper():
                    inline_pks.append(match.group(1))
        fks = [
            {
                "name": f[0],
                "local": clean_cols(f[1]),
                "target": f[2],
                "target_cols": clean_cols(f[3]),
            }
            for f in FK_RE.findall(body)
        ]
        uniques = [u[0] for u in UNIQUE_RE.findall(body)]
        pks = [clean_cols(p) for p in PK_RE.findall(body)] or inline_pks
        tables.append(
            {
                "name": name,
                "columns": columns,
                "fks": fks,
                "uniques": uniques,
                "pk": pks[0] if pks else "",
            }
        )
    routines = {
        "Vistas": uniq(VIEW_RE.findall(text)),
        "Triggers": uniq(TRIGGER_RE.findall(text)),
        "Procedimientos": uniq(PROC_RE.findall(text)),
        "Funciones": uniq(FUNC_RE.findall(text)),
    }
    return tables, routines


def count_backend_refs(root: Path, table_names: list[str]) -> Counter:
    counts: Counter = Counter()
    patterns = {name: re.compile(rf"\b{re.escape(name)}\b") for name in table_names}
    for path in root.rglob("*"):
        if not path.is_file() or path.suffix not in {".js", ".ts", ".mjs", ".cjs"}:
            continue
        if any(part in {"node_modules", "uploads", "coverage", "dist"} for part in path.parts):
            continue
        try:
            content = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        for name, pattern in patterns.items():
            counts[name] += len(pattern.findall(content))
    return counts


def main() -> int:
    if len(sys.argv) != 4:
        print(__doc__)
        return 2
    schema, api_root, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    tables, routines = parse_schema(schema)
    refs = count_backend_refs(api_root, [t["name"] for t in tables])

    lines: list[str] = []
    lines.append("# Inventario de la base de datos\n")
    lines.append(
        "> Generado por `db/analysis/generate_inventory.py` a partir de "
        f"`{schema}`. Solo lectura.\n"
    )
    lines.append("| Objeto | Cantidad |")
    lines.append("|---|---:|")
    lines.append(f"| Tablas | {len(tables)} |")
    for kind, names in routines.items():
        lines.append(f"| {kind} | {len(names)} |")

    lines.append("\n## Tablas\n")
    lines.append("| Tabla | Columnas | PK | FKs salientes | Únicos | Refs. backend |")
    lines.append("|---|---:|---|---|---:|---:|")
    for table in sorted(tables, key=lambda t: t["name"]):
        fk_targets = ", ".join(sorted({fk["target"] for fk in table["fks"]})) or "—"
        pk = f"`{table['pk']}`" if table["pk"] else "—"
        lines.append(
            f"| `{table['name']}` | {len(table['columns'])} | "
            f"{pk} | {fk_targets} | {len(table['uniques'])} | "
            f"{refs[table['name']]} |"
        )

    lines.append("\n## Relaciones (FK)\n")
    for table in sorted(tables, key=lambda t: t["name"]):
        for fk in table["fks"]:
            lines.append(
                f"- `{table['name']}.{fk['local']}` → "
                f"`{fk['target']}.{fk['target_cols']}`"
            )

    for kind, names in routines.items():
        lines.append(f"\n## {kind}\n")
        if not names:
            lines.append("- No se detectaron.\n")
            continue
        for name in names:
            lines.append(f"- `{name}`")
        lines.append("")

    text = schema.read_text(encoding="utf-8", errors="replace")
    schema_hits = {t["name"]: text.count(f"`{t['name']}`") for t in tables}
    orphan = sorted(t["name"] for t in tables if refs[t["name"]] == 0)
    dead = sorted(
        t["name"]
        for t in tables
        if refs[t["name"]] == 0 and schema_hits[t["name"]] <= 3
    )
    lines.append("\n## Señales para revisar\n")
    lines.append("### Tablas sin referencias en el backend\n")
    if orphan:
        for name in orphan:
            extra = " (usada por vistas/triggers)" if schema_hits[name] > 3 else ""
            lines.append(f"- `{name}`{extra}")
    else:
        lines.append("- Ninguna.\n")
    lines.append("\n### Tablas posiblemente muertas\n")
    if dead:
        for name in dead:
            lines.append(f"- `{name}`: sin backend y sin uso en vistas/triggers.")
    else:
        lines.append("- Ninguna.\n")
    lines.append("\n### Tablas sin FK salientes\n")
    for name in sorted(t["name"] for t in tables if not t["fks"]):
        lines.append(f"- `{name}`")
    lines.append("\n### Tablas más referenciadas por el backend\n")
    for name, count in refs.most_common(15):
        lines.append(f"- `{name}`: {count}")

    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Inventario escrito en {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
