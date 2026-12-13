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

import {beforeEach, describe, expect, test} from '@jest/globals';

// @ts-ignore
import {init, selectedLabels} from '../../main/resources/org/biouno/unochoice/common/selected-values.js';

function checkbox(value: string, label: string, checked = false): string {
    return `<div><div class="jenkins-checkbox">` +
        `<input type="checkbox" name="value" value="${value}" title="${label}"${checked ? ' checked' : ''}>` +
        `<label class="attach-previous">${label}</label></div></div>`;
}

function shown(): string[] {
    return Array.from(document.querySelectorAll('.ac-selected-values__list li')).map(li => li.textContent || '');
}

function count(): string {
    return document.querySelector('.ac-selected-values__count')!.textContent || '';
}

// Lets the MutationObserver callbacks run.
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('selected values box', () => {
    let box: HTMLElement;

    beforeEach(() => {
        document.body.innerHTML = `
            <div name="parameter" class="active-choice">
              <div id="ecp_p1" class="dynamic_checkbox ac-container__wrapper">
                <div id="tbl_ecp_p1" class="ac-container">
                  ${checkbox('a', 'Alpha', true)}
                  ${checkbox('b', 'Beta')}
                  ${checkbox('c', 'Gamma', true)}
                </div>
              </div>
              <div class="jenkins-card ac-selected-values" data-random-name="p1" data-empty-text="None selected">
                <div class="jenkins-card__title"><span>Selected</span><span class="ac-selected-values__count">0</span></div>
                <div class="jenkins-card__content"><ul class="ac-selected-values__list"></ul></div>
              </div>
            </div>`;
        box = document.querySelector('.ac-selected-values') as HTMLElement;
    });

    test('lists the boxes checked when the page loads', () => {
        init(box);
        expect(shown()).toEqual(['Alpha', 'Gamma']);
        expect(count()).toBe('2');
    });

    test('updates when a box is clicked', () => {
        init(box);
        (document.querySelector('input[value="b"]') as HTMLInputElement).click();
        expect(shown()).toEqual(['Alpha', 'Beta', 'Gamma']);
        (document.querySelector('input[value="a"]') as HTMLInputElement).click();
        expect(shown()).toEqual(['Beta', 'Gamma']);
        expect(count()).toBe('2');
    });

    test('shows the empty text when nothing is checked', () => {
        document.querySelectorAll('input').forEach(input => (input as HTMLInputElement).checked = false);
        init(box);
        expect(shown()).toEqual(['None selected']);
        expect(count()).toBe('0');
    });

    test('follows the boxes when the filter or a cascade update rebuilds them', async () => {
        init(box);
        // Like the filter: the list is emptied and only the matching (existing) inputs are put back.
        const list = document.getElementById('tbl_ecp_p1')!;
        const gamma = list.querySelector('input[value="c"]')!.closest('#tbl_ecp_p1 > div')!;
        list.replaceChildren(gamma);
        await flush();
        expect(shown()).toEqual(['Gamma']);

        // Like a cascade update: new inputs are created.
        list.innerHTML = checkbox('x', 'Xi', true) + checkbox('y', 'Ypsilon');
        await flush();
        expect(shown()).toEqual(['Xi']);
        expect(count()).toBe('1');
    });

    test('shows labels from the script as text, never as HTML', () => {
        const list = document.getElementById('tbl_ecp_p1')!;
        list.innerHTML = checkbox('evil', '&lt;img src=x onerror=alert(1)&gt;', true);
        init(box);
        expect(shown()).toEqual(['<img src=x onerror=alert(1)>']);
        expect(box.querySelector('img')).toBeNull();
    });

    test('falls back to the title when a box has no label', () => {
        const list = document.getElementById('tbl_ecp_p1')!;
        list.innerHTML = '<div><input type="checkbox" value="k" title="Kappa" checked></div>';
        expect(selectedLabels(document.getElementById('ecp_p1'))).toEqual(['Kappa']);
    });

    test('does nothing when the check boxes are not on the page', () => {
        box.dataset.randomName = 'missing';
        expect(() => init(box)).not.toThrow();
        expect(shown()).toEqual([]);
    });
});
