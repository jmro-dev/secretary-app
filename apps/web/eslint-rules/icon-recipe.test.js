import { describe, it } from 'vitest';
import { RuleTester } from 'eslint';
import { iconRecipe } from './icon-recipe.js';

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
    languageOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        parserOptions: { ecmaFeatures: { jsx: true } },
    },
});

ruleTester.run('icon-recipe', iconRecipe, {
    valid: [
        '<Icon name="CLOSE" size="md" tone="muted" />',
        '<Icon name={iconName} size={size} />',
        '<IconBadge icon="WARNING" size="xl" tone="warning" />',
        '<IconButton icon="CLOSE" label="Cerrar" size="sm" />',
        '<Button size="1.1rem" color="red" />',
    ],
    invalid: [
        {
            code: '<Icon name="close" />',
            errors: [{ messageId: 'rawGlyph', data: { value: 'close', hint: ' (CLOSE)' } }],
        },
        {
            code: '<Icon name="pets" />',
            errors: [{ messageId: 'rawGlyph' }],
        },
        {
            code: '<Icon name="NOPE" />',
            errors: [{ messageId: 'unknownKey' }],
        },
        {
            code: '<Icon name="ADD" size="1.1rem" color="red" onIconClick={f} />',
            errors: [{ messageId: 'badSize' }, { messageId: 'color' }, { messageId: 'onIconClick' }],
        },
        {
            code: '<IconBadge icon="ADD" size="hero" tone="error" />',
            errors: [{ messageId: 'badSize' }, { messageId: 'badTone' }],
        },
    ],
});
