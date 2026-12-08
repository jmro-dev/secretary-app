/**
 * Regla local `local/money-format`: la plata y los números se formatean en un
 * solo lugar (src/utils/format.js), siempre en es-AR.
 *
 *   formatMoney(monto)                  -> "$ 12.500"
 *   formatMoney(monto, { cents: true }) -> "$ 12.500,00" (comprobantes)
 *   formatNumber(valor)                 -> "12.500"
 *
 * Marca:
 *  - `toLocaleString()` / `toLocaleDateString()` / `toLocaleTimeString()` sin
 *    locale: el resultado depende del idioma del navegador o del sistema;
 *  - `new Intl.NumberFormat(...)` fuera de utils/format.js;
 *  - un "$" escrito a mano delante de un valor (`$${x}`, `<td>${x}</td>`,
 *    `'$' + x`): el símbolo lo pone formatMoney;
 *  - montos literales en textos ("$0.00", "Reservar ($50)").
 */
const FORMAT_FILE = /src[\\/]utils[\\/]format\.js$/;
const LOCALE_METHODS = new Set(['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']);
const ENDS_WITH_DOLLAR = /\$\s*$/;
const LITERAL_AMOUNT = /\$\s?\d/;

export const moneyFormat = {
    meta: {
        type: 'problem',
        docs: { description: 'Plata y números solo con formatMoney/formatNumber (src/utils/format.js).' },
        schema: [],
        messages: {
            noLocale: '`{{method}}()` sin locale depende del navegador: usá formatMoney/formatNumber de utils/format, o pasá \'es-AR\' para fechas.',
            noIntl: '`Intl.NumberFormat` solo vive en utils/format.js: usá formatMoney o formatNumber.',
            handDollar: '"$" escrito a mano delante de un valor: usá formatMoney(valor), que ya pone el símbolo.',
            literalAmount: 'Monto escrito como texto: usá formatMoney(valor) (en traducciones, un {price} reemplazado con formatMoney).',
        },
    },
    create(context) {
        const inFormatFile = FORMAT_FILE.test(context.filename);
        return {
            CallExpression(node) {
                const callee = node.callee;
                if (callee.type !== 'MemberExpression' || callee.property.type !== 'Identifier') return;
                if (!LOCALE_METHODS.has(callee.property.name) || node.arguments.length > 0) return;
                context.report({ node, messageId: 'noLocale', data: { method: callee.property.name } });
            },
            NewExpression(node) {
                if (inFormatFile) return;
                const c = node.callee;
                if (c.type === 'MemberExpression' && c.object.name === 'Intl' && c.property.name === 'NumberFormat') {
                    context.report({ node, messageId: 'noIntl' });
                }
            },
            Literal(node) {
                if (typeof node.value === 'string' && LITERAL_AMOUNT.test(node.value)) {
                    context.report({ node, messageId: 'literalAmount' });
                }
            },
            JSXText(node) {
                if (LITERAL_AMOUNT.test(node.value)) context.report({ node, messageId: 'literalAmount' });
            },
            TemplateLiteral(node) {
                node.quasis.forEach((q, i) => {
                    if (LITERAL_AMOUNT.test(q.value.cooked ?? '')) context.report({ node: q, messageId: 'literalAmount' });
                    if (i < node.expressions.length && ENDS_WITH_DOLLAR.test(q.value.cooked ?? '')) {
                        context.report({ node: node.expressions[i], messageId: 'handDollar' });
                    }
                });
            },
            JSXExpressionContainer(node) {
                const parent = node.parent;
                if (!parent || !Array.isArray(parent.children)) return;
                const prev = parent.children[parent.children.indexOf(node) - 1];
                if (prev && prev.type === 'JSXText' && ENDS_WITH_DOLLAR.test(prev.value)) {
                    context.report({ node, messageId: 'handDollar' });
                }
            },
            BinaryExpression(node) {
                if (node.operator !== '+') return;
                const l = node.left;
                if (l.type === 'Literal' && typeof l.value === 'string' && ENDS_WITH_DOLLAR.test(l.value)) {
                    context.report({ node: node.right, messageId: 'handDollar' });
                }
            },
        };
    },
};
