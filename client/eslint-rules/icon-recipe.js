/**
 * Regla local `local/icon-recipe`: todo ícono sigue la misma receta.
 *
 *   <Icon name="CLOSE" size="md" tone="muted" />
 *   <IconBadge icon="WARNING" size="md" tone="warning" />
 *   <IconButton icon="CLOSE" label={t('close')} onClick={…} />
 *
 * Marca:
 *  - nombres que no son claves de ICONS (glifos crudos como "close");
 *  - tamaños fuera de la escala (`size="1.1rem"`);
 *  - tonos desconocidos, el prop `color` libre y `style` (Icon lo ignora);
 *  - `onIconClick` (usar IconButton).
 */
import { ICONS, ICON_SIZES, ICON_TONES } from '../src/constants/icons.js';

const GLYPH_TO_KEY = Object.fromEntries(
    Object.entries(ICONS).map(([key, glyph]) => [glyph, key]).reverse()
);

const TONES = new Set(ICON_TONES);

const COMPONENTS = {
    Icon: { nameProp: 'name', sizes: new Set([...ICON_SIZES, 'inherit']) },
    IconBadge: { nameProp: 'icon', sizes: new Set(['sm', 'md', 'lg', 'xl']) },
    IconButton: { nameProp: 'icon', sizes: new Set(['sm', 'md', 'lg']) },
};

const literalValue = (attr) => {
    const v = attr.value;
    if (!v) return undefined;
    if (v.type === 'Literal') return v.value;
    if (v.type === 'JSXExpressionContainer' && v.expression.type === 'Literal') return v.expression.value;
    return undefined;
};

export const iconRecipe = {
    meta: {
        type: 'suggestion',
        docs: { description: 'Íconos con receta única: clave de ICONS, escala de tamaños y tonos.' },
        schema: [],
        messages: {
            rawGlyph: 'Glifo crudo "{{value}}": usá la clave de ICONS{{hint}}.',
            unknownKey: '"{{value}}" no es una clave de ICONS (constants/icons.js).',
            badSize: 'size="{{value}}" está fuera de la escala de {{component}}: usá {{allowed}}.',
            badTone: 'tone="{{value}}" no existe: usá {{allowed}}.',
            color: 'No uses `color` en <Icon>: usá `tone`.',
            style: '<Icon> no acepta `style` (se ignora): usá `size` y `tone`.',
            onIconClick: 'No uses `onIconClick`: usá <IconButton>.',
        },
    },
    create(context) {
        return {
            JSXOpeningElement(node) {
                if (node.name.type !== 'JSXIdentifier') return;
                const component = node.name.name;
                const spec = COMPONENTS[component];
                if (!spec) return;

                for (const attr of node.attributes) {
                    if (attr.type !== 'JSXAttribute') continue;
                    const prop = attr.name.name;
                    const value = literalValue(attr);

                    if (prop === spec.nameProp && typeof value === 'string' && !(value in ICONS)) {
                        if (/^[a-z0-9_]+$/.test(value)) {
                            const key = GLYPH_TO_KEY[value];
                            context.report({
                                node: attr,
                                messageId: 'rawGlyph',
                                data: { value, hint: key ? ` (${key})` : ' (agregala en constants/icons.js)' },
                            });
                        } else {
                            context.report({ node: attr, messageId: 'unknownKey', data: { value } });
                        }
                    }

                    if (prop === 'size' && typeof value === 'string' && !spec.sizes.has(value)) {
                        context.report({
                            node: attr,
                            messageId: 'badSize',
                            data: { value, component, allowed: [...spec.sizes].join(' | ') },
                        });
                    }

                    if (prop === 'tone' && typeof value === 'string' && !TONES.has(value)) {
                        context.report({
                            node: attr,
                            messageId: 'badTone',
                            data: { value, allowed: ICON_TONES.join(' | ') },
                        });
                    }

                    if (component === 'Icon' && prop === 'color') {
                        context.report({ node: attr, messageId: 'color' });
                    }

                    if (component === 'Icon' && prop === 'style') {
                        context.report({ node: attr, messageId: 'style' });
                    }

                    if (component === 'Icon' && prop === 'onIconClick') {
                        context.report({ node: attr, messageId: 'onIconClick' });
                    }
                }
            },
        };
    },
};
