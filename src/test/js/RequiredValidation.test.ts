/**
 * The MIT License (MIT)
 *
 * Copyright (c) 2014-2026 Ioannis Moutsatsos, Bruno P. Kinoshita
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */

import {afterEach, describe, expect, test} from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';
// @ts-ignore
import LoadingGuard from '../../main/js/LoadingGuard.ts';

const SCRIPT = fs.readFileSync(
    path.resolve(__dirname, '../../main/resources/org/biouno/unochoice/common/required-validation.js'),
    'utf8'
);

let onDomContentLoaded: EventListener | undefined;

/**
 * Evaluates the adjunct in a fresh closure and runs its DOMContentLoaded handler.
 * The handler is removed afterwards so state does not leak between tests.
 */
function loadScript() {
    const original = document.addEventListener.bind(document);
    document.addEventListener = ((type: string, listener: EventListener, options?: unknown) => {
        if (type === 'DOMContentLoaded') {
            onDomContentLoaded = listener;
        }
        original(type, listener, options as AddEventListenerOptions);
    }) as typeof document.addEventListener;
    try {
        window.eval(SCRIPT);
    } finally {
        document.addEventListener = original;
    }
    document.dispatchEvent(new Event('DOMContentLoaded'));
}

function holder(paramName: string, label: string): string {
    return `<span class="ac-required-data-holder" data-param-name="${paramName}" data-param-label="${label}"></span>`;
}

// Markup mirrors choiceParameterCommon.jelly, radioContent.jelly and checkboxContent.jelly.
function multiSelect(id: string, selected: string[]): string {
    const options = ['a', 'b', 'c']
        .map((v) => `<option value="${v}"${selected.includes(v) ? ' selected' : ''}>${v}</option>`)
        .join('');
    return `<div name="parameter" id="${id}" class="active-choice">
        <input type="hidden" name="name" value="A" />
        <select name="value" multiple="multiple">${options}</select>
      </div>${holder(id, 'A')}`;
}

function radio(id: string, checked?: number): string {
    const items = ['a1', 'a2', 'a3'].map((v, i) => `
        <div class="jenkins-radio">
          <input name="B" value="${v}" otherid="ecp_${id}_${i}" type="radio" class="jenkins-radio__input radio-content-radio-input"${checked === i ? ' checked' : ''} />
          <label>${v}</label>
          <input name="${checked === i ? 'value' : ''}" value="${v}" class="B" type="hidden" id="ecp_${id}_${i}" />
        </div>`).join('');
    return `<div name="parameter" id="${id}" class="active-choice">
        <input type="hidden" name="name" value="B" />
        <div id="ecp_${id}" class="ac-container__wrapper"><div class="ac-container">${items}</div></div>
      </div>${holder(id, 'B')}`;
}

function checkbox(id: string, checked: number[], disabled: number[] = []): string {
    const items = ['x', 'y'].map((v, i) => `
        <div class="jenkins-checkbox">
          <input name="value" value="${v}" type="checkbox"${checked.includes(i) ? ' checked' : ''}${disabled.includes(i) ? ' disabled' : ''} />
        </div>`).join('');
    return `<div name="parameter" id="${id}" class="active-choice">
        <input type="hidden" name="name" value="D" />
        <div class="dynamic_checkbox ac-container__wrapper"><div class="ac-container">${items}</div></div>
      </div>${holder(id, 'D')}`;
}

function singleSelect(id: string): string {
    return `<div name="parameter" id="${id}" class="active-choice">
        <input type="hidden" name="name" value="c" />
        <select name="value"><option value="wine">wine</option><option value="water">water</option></select>
      </div>${holder(id, 'c')}`;
}

function render(...params: string[]): HTMLButtonElement {
    document.body.innerHTML = `<form>${params.join('')}<button name="Submit" class="jenkins-button--primary">Build</button></form>`;
    loadScript();
    return document.querySelector('button[name="Submit"]') as HTMLButtonElement;
}

afterEach(() => {
    if (onDomContentLoaded) {
        document.removeEventListener('DOMContentLoaded', onDomContentLoaded);
        onDomContentLoaded = undefined;
    }
    document.body.innerHTML = '';
    delete (window as any).UnoChoice;
});

// MutationObserver callbacks are delivered as microtasks.
const flushObservers = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('required-validation', () => {
    test('enables Build when multi-select, radio and single select all have values', () => {
        const button = render(multiSelect('pA', ['a']), radio('pB', 0), singleSelect('pC'));
        expect(button.disabled).toBe(false);
        expect(document.getElementById('ac-required-error-pB')!.style.display).toBe('none');
    });

    test('disables Build while a required radio has no selection, enables it once checked', () => {
        const button = render(radio('pB'));
        expect(button.disabled).toBe(true);
        expect(document.getElementById('ac-required-error-pB')!.style.display).toBe('block');

        const input = document.querySelector('#pB input[type="radio"]') as HTMLInputElement;
        input.checked = true;
        input.dispatchEvent(new Event('change', {bubbles: true}));
        expect(button.disabled).toBe(false);
    });

    test('treats a multi-select with no selected options as empty', () => {
        const button = render(multiSelect('pA', []));
        expect(button.disabled).toBe(true);
    });

    test('detects a multi-select selection that is not the first option', () => {
        const button = render(multiSelect('pA', ['c']));
        expect(button.disabled).toBe(false);
    });

    test('ignores checked checkboxes that are disabled', () => {
        expect(render(checkbox('pD', [0], [0])).disabled).toBe(true);
    });

    test('accepts a checked, enabled checkbox', () => {
        expect(render(checkbox('pD', [1])).disabled).toBe(false);
    });

    test('keeps Build disabled when a cascade update empties a required parameter (#1014)', async () => {
        document.body.innerHTML = `<form>${multiSelect('pA', ['a'])}<div class="jenkins-buttons-row"><button name="Submit" class="jenkins-button--primary">Build</button></div></form>`;
        const guard = new LoadingGuard(document);
        (window as any).UnoChoice = {loadingGuard: guard};
        loadScript();
        const button = document.querySelector('button[name="Submit"]') as HTMLButtonElement;
        expect(button.disabled).toBe(false);

        // Mirrors CascadeParameter#update: the guard disables Build, the options are replaced, then it settles.
        const done = guard.begin(document.getElementById('pA')!);
        expect(button.disabled).toBe(true);
        const select = document.querySelector('#pA select') as HTMLSelectElement;
        while (select.options.length > 0) select.remove(0);
        ['d', 'e'].forEach((v) => select.add(new Option(v, v)));
        await flushObservers();
        done();

        expect(button.disabled).toBe(true);
        expect(document.getElementById('ac-required-error-pA')!.style.display).toBe('block');
    });

    test('does not re-enable Build while the loading guard is busy', async () => {
        document.body.innerHTML = `<form>${multiSelect('pA', [])}<div class="jenkins-buttons-row"><button name="Submit" class="jenkins-button--primary">Build</button></div></form>`;
        const guard = new LoadingGuard(document);
        (window as any).UnoChoice = {loadingGuard: guard};
        loadScript();
        const button = document.querySelector('button[name="Submit"]') as HTMLButtonElement;
        expect(button.disabled).toBe(true);

        const done = guard.begin(document.getElementById('pA')!);
        const option = document.querySelector('#pA option') as HTMLOptionElement;
        option.selected = true;
        option.parentElement!.dispatchEvent(new Event('change', {bubbles: true}));
        expect(button.disabled).toBe(true);

        done();
        expect(button.disabled).toBe(false);
    });

    test('leaves Build disabled by another script after a cascade update settles', () => {
        document.body.innerHTML = `<form>${multiSelect('pA', ['a'])}<div class="jenkins-buttons-row"><button name="Submit" class="jenkins-button--primary">Build</button></div></form>`;
        const guard = new LoadingGuard(document);
        (window as any).UnoChoice = {loadingGuard: guard};
        loadScript();
        const button = document.querySelector('button[name="Submit"]') as HTMLButtonElement;
        expect(button.disabled).toBe(false);

        button.disabled = true; // e.g. another plugin's validation
        guard.begin(document.getElementById('pA')!)();

        expect(button.disabled).toBe(true);
    });
});
