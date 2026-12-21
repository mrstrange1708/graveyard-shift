import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repairPrompt } from '../src/tirion.js';

test('repairPrompt correctly names test and sonar sources', () => {
    const prompt = repairPrompt({
        migration: {},
        file: 'test.js',
        testOutputTail: 'test content',
        sonarIssues: [{ severity: 'major', rule: 'rule', line: 1, message: 'issue' }]
    });

    assert.ok(prompt.includes('<<<'), 'Should have boundary');
    assert.ok(prompt.includes('from tests'), 'Should label test source as tests');
    assert.ok(prompt.includes('from SonarQube'), 'Should label sonar source as SonarQube');
});
