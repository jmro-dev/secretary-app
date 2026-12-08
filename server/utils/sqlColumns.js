/**
 * Nombres de columna en SQL armado a mano.
 *
 * Los valores siempre van como parámetros (`?`), pero los nombres de columna no se pueden
 * parametrizar. Varios repositorios arman `SET col = ?` con las claves del objeto que reciben,
 * y en algunos casos esas claves vienen del cuerpo del pedido. Sin validar, una clave como
 * "price = 0, user_id" es inyección SQL.
 *
 * assertColumn acepta solo identificadores simples y los devuelve entre backticks.
 * Que la columna exista y se pueda editar lo decide cada repositorio (ver doctorRepository).
 */
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

function assertColumn(name) {
    if (typeof name !== 'string' || !IDENTIFIER.test(name)) {
        const err = new Error(`Columna inválida: ${String(name).slice(0, 40)}`);
        err.status = 400;
        throw err;
    }
    return `\`${name}\``;
}

/** `col1` = ?, `col2` = ? a partir de las claves de updates. */
function setClause(updates) {
    return Object.keys(updates).map(k => `${assertColumn(k)} = ?`).join(', ');
}

module.exports = { assertColumn, setClause };
