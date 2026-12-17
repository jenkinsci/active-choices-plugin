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

import {afterEach, beforeAll, beforeEach, describe, expect, jest, test} from '@jest/globals';
import fs from 'fs';
import path from 'path';

// UnoChoice.es6 expects Jenkins' globals, so they are set before it is loaded.
// @ts-ignore
const jQuery = require('jquery');
// @ts-ignore
(global as any).jQuery3 = jQuery;
// @ts-ignore
(global as any).Behaviour = {
    applySubtree: () => {
    }
};

const SEPARATOR = '__LESEP__';
let UnoChoice: any;
// Per bound object: computes [values, keys] from the referenced values sent by doUpdate.
let backends: { [id: string]: (refs: { [name: string]: string }) => any } = {};
let refsById: { [id: string]: { [name: string]: string } } = {};
let doUpdateCounts: { [id: string]: number } = {};
let failing: { [url: string]: boolean } = {};
let log: string[] = [];
let observer: MutationObserver | null = null;

const later = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Mimics Stapler: slow responses, and response bodies that arrive later still (the callback runs after the body).
function fakeFetch(url: string, init: any): Promise<any> {
    let [, id, method] = url.match(/\/bound\/([^/]+)\/(.+)$/) as RegExpMatchArray;
    let args = JSON.parse(init.body);
    return later(15 + Math.random() * 25).then(() => {
        if (failing[url]) {
            return {ok: false, status: 500, statusText: 'Server Error', headers: new Map()};
        }
        let data: any = null;
        if (method === 'doUpdate') {
            doUpdateCounts[id] = (doUpdateCounts[id] || 0) + 1;
            refsById[id] = {};
            String(args[0]).split(SEPARATOR).filter(Boolean).forEach(pair => {
                let [name, value] = pair.split('=');
                refsById[id][name] = value;
            });
        } else if (method === 'getChoicesAsStringForUI') {
            data = backends[id](refsById[id] || {});
        } else {
            let values = backends[id](refsById[id] || {});
            data = [values, values];
        }
        return {
            ok: true,
            status: 200,
            statusText: 'OK',
            headers: new Map([['content-type', 'application/json;charset=UTF-8']]),
            json: () => later(10 + Math.random() * 20).then(() => data),
        };
    });
}

function selectOf(id: string): HTMLSelectElement {
    return document.querySelector(`#${id} select`) as HTMLSelectElement;
}

function options(id: string): string[] {
    return Array.prototype.map.call(selectOf(id).options, (o: HTMLOptionElement) => o.value) as string[];
}

function build(): HTMLButtonElement {
    return document.getElementById('build') as HTMLButtonElement;
}

function activeChoice(id: string, name: string): string {
    return `<div id="${id}-spinner" class="ac-spinner"></div>
        <div name="parameter" id="${id}" class="active-choice"><input type="hidden" name="name" value="${name}">
            <div class="jenkins-select ac-ignore"><select name="value" class="jenkins-select__input"></select></div></div>`;
}

// Resolves once nothing has been pending for a while; fails the test if it never settles.
async function settle(): Promise<void> {
    let quiet = 0;
    for (let i = 0; i < 500 && quiet < 10; i++) {
        await later(10);
        quiet = UnoChoice.loadingGuard.pending === 0 ? quiet + 1 : 0;
    }
    expect(UnoChoice.loadingGuard.pending).toBe(0);
}

beforeAll(() => {
    // @ts-ignore
    (global as any).fetch = fakeFetch;
    // @ts-ignore
    require('../../main/js/UnoChoice.es6');
    UnoChoice = (window as any).UnoChoice;
});

beforeEach(async () => {
    // Every test starts from a fresh page; the module-level guard and parameter list are reset.
    await settle();
    UnoChoice.cascadeParameters.length = 0;
    UnoChoice.loadingGuard.failed = false;
    UnoChoice.loadingGuard.forms = [];
    UnoChoice.loadingGuard.statuses = [];
    UnoChoice.loadingGuard.disabledByGuard = [];
    if (observer) observer.disconnect();
    document.body.innerHTML = '';
    refsById = {};
    doUpdateCounts = {};
    failing = {};
    log = [];
});

// Build must stay disabled from the first scheduled update until the very last render.
function expectNoEarlyEnable(): void {
    let lastRender = log.map(e => e.startsWith('render:')).lastIndexOf(true);
    let firstEnable = log.indexOf('build:enabled');
    expect(lastRender).toBeGreaterThanOrEqual(0);
    expect(firstEnable).toBeGreaterThan(lastRender);
}

describe('Build button while cascading parameters update (JENKINS-73556)', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <form name="parameters" class="jenkins-form">
                <div name="parameter"><input type="hidden" name="name" value="Environment">
                    <div class="jenkins-select"><select name="value" class="jenkins-select__input">
                        <option value="a" selected>a</option><option value="b">b</option></select></div></div>
                ${activeChoice('service', 'Service')}
                ${activeChoice('version', 'Version')}
                <div class="jenkins-buttons-row"><button id="build" class="jenkins-button jenkins-button--primary">Build</button>
                    <a href="./" class="jenkins-button">Cancel</a></div>
            </form>`;
        backends = {
            service: refs => [`${refs.Environment}-svc1`, `${refs.Environment}-svc2`],
            version: refs => [`${refs.Service}-v1`],
        };
        // Records, in order, every re-render of a dependent select and every change of the Build button.
        observer = new MutationObserver(records => records.forEach(r => {
            if (r.type === 'attributes') {
                log.push(build().disabled ? 'build:disabled' : 'build:enabled');
            } else if ((r.target as Element).tagName === 'SELECT') {
                log.push(`render:${(r.target as Element).closest('[id]')!.id}`);
            }
        }));
        observer.observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['disabled']});
        for (let [id, name, refs] of [['service', 'Service', ['Environment']], ['version', 'Version', ['Service']]] as [string, string, string[]][]) {
            let proxy = UnoChoice.makeStaplerProxy2(`/bound/${id}`, 'crumb', ['doUpdate', 'getChoicesForUI']);
            UnoChoice.renderCascadeChoiceParameter(`#${id}`, false, name, id, 0, id, refs, proxy);
        }
    });
    test('is disabled as soon as the initial updates are scheduled, until the whole cascade has rendered', async () => {
        expect(build().disabled).toBe(true);
        await settle();
        expect(options('service')).toEqual(['a-svc1', 'a-svc2']);
        expect(options('version')).toEqual(['a-svc1-v1']);
        expect(build().disabled).toBe(false);
        expectNoEarlyEnable();
        expect(document.querySelector('.ac-loading-status')!.textContent).toBe('');
    });

    test('is disabled while a change cascades through dependent parameters', async () => {
        await settle();
        log = [];
        let environment = document.querySelector('select') as HTMLSelectElement;
        environment.value = 'b';
        jQuery(environment).trigger('change');
        expect(build().disabled).toBe(true);
        expect(document.querySelector('.ac-loading-status')!.textContent).toMatch(/^Calculating parameters/);
        await settle();
        expect(options('service')).toEqual(['b-svc1', 'b-svc2']);
        expect(options('version')).toEqual(['b-svc1-v1']);
        expect(build().disabled).toBe(false);
        expectNoEarlyEnable();
    });

    test('blocks form submission while updating', async () => {
        let event = new Event('submit', {bubbles: true, cancelable: true});
        document.querySelector('form')!.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        await settle();
        let after = new Event('submit', {bubbles: true, cancelable: true});
        document.querySelector('form')!.dispatchEvent(after);
        expect(after.defaultPrevented).toBe(false);
    });

    test('stays disabled with a reload message when an update fails', async () => {
        await settle();
        failing['/bound/version/getChoicesForUI'] = true;
        let environment = document.querySelector('select') as HTMLSelectElement;
        environment.value = 'b';
        jQuery(environment).trigger('change');
        await settle();
        expect(options('service')).toEqual(['b-svc1', 'b-svc2']);
        expect(build().disabled).toBe(true);
        expect(document.querySelector('.ac-loading-status')!.textContent)
                .toBe('A parameter failed to load. Reload the page before building.');
    });
});

describe('Reactive parameter initialization in classic UI and Job UI dialog (GH-1054)', () => {
    const cascadeScriptSource = fs.readFileSync(
        path.resolve(__dirname, '../../main/resources/org/biouno/unochoice/CascadeChoiceParameter/cascade-choice-parameter.js'),
        'utf8'
    );
    const dynamicRefScriptSource = fs.readFileSync(
        path.resolve(__dirname, '../../main/resources/org/biouno/unochoice/DynamicReferenceParameter/dynamic-reference-parameter.js'),
        'utf8'
    );

    const originalBehaviour = (global as any).Behaviour;
    const originalMakeStaplerProxy = (window as any).makeStaplerProxy;
    const readyStateDescriptor = Object.getOwnPropertyDescriptor(document, 'readyState');

    function createBehaviourEngine() {
        const rules: Array<{selector: string; id: string; priority: number; fn: (el: Element) => void}> = [];
        return {
            specify(selector: string, id: string, priority: number, fn: (el: Element) => void) {
                const idx = rules.findIndex(r => r.selector === selector && r.id === id);
                if (idx >= 0) {
                    rules.splice(idx, 1);
                }
                rules.push({selector, id, priority, fn});
                rules.sort((a, b) => a.priority - b.priority);
            },
            applySubtree(startNode: Element | Document, includeSelf?: boolean) {
                rules.forEach(rule => {
                    if (includeSelf && startNode instanceof Element && startNode.matches(rule.selector)) {
                        rule.fn(startNode);
                    }
                    startNode.querySelectorAll(rule.selector).forEach(el => rule.fn(el));
                });
            },
        };
    }

    function setReadyState(state: string) {
        Object.defineProperty(document, 'readyState', {
            configurable: true,
            get: () => state,
        });
    }

    function buildDialogHtml(cascadeProxyName: string, dynamicProxyName: string, suffix: string): string {
        return `
            <form name="parameters" class="jenkins-form">
                <div name="parameter"><input type="hidden" name="name" value="landscape">
                    <div class="jenkins-select"><select name="value" class="jenkins-select__input">
                        <option value="dev" selected>dev</option><option value="prod">prod</option></select></div></div>
                <div id="action-${suffix}-spinner" class="ac-spinner"></div>
                <div name="parameter" id="action-${suffix}" class="active-choice"><input type="hidden" name="name" value="action">
                    <div class="jenkins-select ac-ignore"><select name="value" class="jenkins-select__input">
                        <option value="fallback">fallback</option></select></div></div>
                <span class="cascade-choice-parameter-data-holder"
                    data-proxy-name="${cascadeProxyName}"
                    data-referenced-parameters="landscape"
                    data-param-name="action-${suffix}"
                    data-name="action"
                    data-filterable="false"
                    data-random-name="choice-parameter-action-${suffix}"
                    data-filter-length="1"></span>
                <script src="/plugin/uno-choice/js/UnoChoice.js"></script>
                <script src="/adjuncts/cascade-choice-parameter.js"></script>
                <script src="/$stapler/bound/script/$stapler/bound/cascade-${suffix}?var=${cascadeProxyName}&methods=doUpdate,getChoicesForUI"></script>
                <div id="summary-${suffix}-spinner" class="ac-spinner"></div>
                <div name="parameter" id="summary-${suffix}">
                    <input type="hidden" name="name" value="summary">
                    <div id="formattedHtml_choice-parameter-${suffix}">fallback-html</div>
                </div>
                <span class="dynamic-reference-parameter-data-holder"
                    data-proxy-name="${dynamicProxyName}"
                    data-referenced-parameters="landscape"
                    data-param-name="summary-${suffix}"
                    data-name="summary"></span>
                <script src="/adjuncts/dynamic-reference-parameter.js"></script>
                <script src="/$stapler/bound/script/$stapler/bound/dynamic-${suffix}?var=${dynamicProxyName}&methods=doUpdate,getChoicesAsStringForUI"></script>
                <div class="jenkins-buttons-row"><button id="build" class="jenkins-button jenkins-button--primary">Build</button></div>
            </form>`;
    }

    function runBrowserScript(source: string) {
        // Indirect eval executes in Jest's JSDOM global scope where window, document, and Behaviour reside.
        (0, eval)(source);
    }

    beforeEach(() => {
        document.head.innerHTML = '';
        document.head.dataset.crumbValue = 'test-crumb';
        (global as any).Behaviour = createBehaviourEngine();
        // Simulate Jenkins core's non-Promise Stapler proxy on window to verify no global override is needed.
        (window as any).makeStaplerProxy = () => ({
            doUpdate: () => undefined,
            getChoicesForUI: () => undefined,
            getChoicesAsStringForUI: () => undefined,
        });
        backends = {
            'cascade-1': refs => (refs.landscape === 'prod' ? ['action1', 'action2'] : ['stage', 'skip']),
            'dynamic-1': refs => `summary:${refs.landscape}`,
            'cascade-2': refs => (refs.landscape === 'prod' ? ['action1', 'action2'] : ['stage', 'skip']),
            'dynamic-2': refs => `summary:${refs.landscape}`,
        };
    });

    afterEach(() => {
        (global as any).Behaviour = originalBehaviour;
        (window as any).makeStaplerProxy = originalMakeStaplerProxy;
        (window as any).UnoChoice = UnoChoice;
        if (readyStateDescriptor) {
            Object.defineProperty(document, 'readyState', readyStateDescriptor);
        }
        delete (window as any).cascadeChoiceParameter_1;
        delete (window as any).dynamicReferenceParameter_1;
        delete (window as any).cascadeChoiceParameter_2;
        delete (window as any).dynamicReferenceParameter_2;
    });

    test('initializes both reactive parameter types on classic page load (DOMContentLoaded)', async () => {
        setReadyState('loading');
        document.body.innerHTML = buildDialogHtml('cascadeChoiceParameter_1', 'dynamicReferenceParameter_1', '1');

        runBrowserScript(cascadeScriptSource);
        runBrowserScript(dynamicRefScriptSource);

        // Should wait for DOMContentLoaded while document is still loading.
        expect(options('action-1')).toEqual(['fallback']);
        expect(document.getElementById('formattedHtml_choice-parameter-1')!.innerHTML).toBe('fallback-html');

        setReadyState('complete');
        window.dispatchEvent(new Event('DOMContentLoaded'));
        await settle();

        expect(options('action-1')).toEqual(['stage', 'skip']);
        expect(document.getElementById('formattedHtml_choice-parameter-1')!.innerHTML).toBe('summary:dev');
        expect(document.getElementById('choice-parameter-1-spinner')).not.toBeNull();
    });

    test('initializes both reactive parameter types when dialog HTML is injected after DOMContentLoaded', async () => {
        setReadyState('complete');
        const dialog = document.createElement('dialog');
        dialog.className = 'jenkins-dialog';
        const wrapper = document.createElement('div');
        wrapper.innerHTML = buildDialogHtml('cascadeChoiceParameter_1', 'dynamicReferenceParameter_1', '1');
        const form = wrapper.querySelector('form')!;
        dialog.appendChild(form);
        document.body.appendChild(dialog);

        // Even if Jenkins core's bind.js already ran with non-Promise makeStaplerProxy,
        // resolveStaplerProxy builds a makeStaplerProxy2 instance from the <script src> tag.
        (window as any).cascadeChoiceParameter_1 = (window as any).makeStaplerProxy();
        (window as any).dynamicReferenceParameter_1 = (window as any).makeStaplerProxy();

        runBrowserScript(cascadeScriptSource);
        runBrowserScript(dynamicRefScriptSource);
        (global as any).Behaviour.applySubtree(form, true);
        await settle();

        expect(options('action-1')).toEqual(['stage', 'skip']);
        expect(document.getElementById('formattedHtml_choice-parameter-1')!.innerHTML).toBe('summary:dev');

        // Changing referenced parameter updates both reactive parameters inside the dialog.
        const landscape = selectOf('action-1').closest('form')!.querySelector('select') as HTMLSelectElement;
        landscape.value = 'prod';
        jQuery(landscape).trigger('change');
        await settle();

        expect(options('action-1')).toEqual(['action1', 'action2']);
        expect(document.getElementById('formattedHtml_choice-parameter-1')!.innerHTML).toBe('summary:prod');
    });

    test('initializes when UnoChoice and proxy scripts become available after Behaviour.applySubtree', async () => {
        setReadyState('complete');
        const dialog = document.createElement('dialog');
        const wrapper = document.createElement('div');
        wrapper.innerHTML = `
            <form name="parameters" class="jenkins-form">
                <div name="parameter"><input type="hidden" name="name" value="landscape">
                    <div class="jenkins-select"><select name="value" class="jenkins-select__input">
                        <option value="dev" selected>dev</option><option value="prod">prod</option></select></div></div>
                <div id="action-1-spinner" class="ac-spinner"></div>
                <div name="parameter" id="action-1" class="active-choice"><input type="hidden" name="name" value="action">
                    <div class="jenkins-select ac-ignore"><select name="value" class="jenkins-select__input">
                        <option value="fallback">fallback</option></select></div></div>
                <span class="cascade-choice-parameter-data-holder"
                    data-proxy-name="deferredCascadeProxy"
                    data-referenced-parameters="landscape"
                    data-param-name="action-1"
                    data-name="action"
                    data-filterable="false"
                    data-random-name="choice-parameter-action-1"
                    data-filter-length="1"></span>
                <script id="unochoice-script" src="/plugin/uno-choice/js/UnoChoice.js"></script>
                <script src="/adjuncts/cascade-choice-parameter.js"></script>
                <div id="summary-1-spinner" class="ac-spinner"></div>
                <div name="parameter" id="summary-1">
                    <input type="hidden" name="name" value="summary">
                    <div id="formattedHtml_choice-parameter-1">fallback-html</div>
                </div>
                <span class="dynamic-reference-parameter-data-holder"
                    data-proxy-name="deferredDynamicProxy"
                    data-referenced-parameters="landscape"
                    data-param-name="summary-1"
                    data-name="summary"></span>
                <script src="/adjuncts/dynamic-reference-parameter.js"></script>
            </form>`;
        const form = wrapper.querySelector('form')!;
        dialog.appendChild(form);
        document.body.appendChild(dialog);

        // Simulate UnoChoice.js not yet loaded when adjuncts and Behaviour.applySubtree execute.
        delete (window as any).UnoChoice;
        runBrowserScript(cascadeScriptSource);
        runBrowserScript(dynamicRefScriptSource);
        (global as any).Behaviour.applySubtree(form, true);

        expect(options('action-1')).toEqual(['fallback']);
        expect(document.getElementById('formattedHtml_choice-parameter-1')!.innerHTML).toBe('fallback-html');

        // UnoChoice.js finishes loading after applySubtree; proxy scripts arrive even later.
        (window as any).UnoChoice = UnoChoice;
        document.getElementById('unochoice-script')!.dispatchEvent(new Event('load'));
        await later(30);

        (window as any).deferredCascadeProxy = UnoChoice.makeStaplerProxy2('/bound/cascade-1', 'crumb', ['doUpdate', 'getChoicesForUI']);
        (window as any).deferredDynamicProxy = UnoChoice.makeStaplerProxy2('/bound/dynamic-1', 'crumb', ['doUpdate', 'getChoicesAsStringForUI']);

        await settle();

        expect(options('action-1')).toEqual(['stage', 'skip']);
        expect(document.getElementById('formattedHtml_choice-parameter-1')!.innerHTML).toBe('summary:dev');
        delete (window as any).deferredCascadeProxy;
        delete (window as any).deferredDynamicProxy;
    });

    test('is idempotent across repeated Behaviour.applySubtree calls and subsequent dialog opens', async () => {
        setReadyState('complete');
        const dialog = document.createElement('dialog');
        const wrapper = document.createElement('div');
        wrapper.innerHTML = buildDialogHtml('cascadeChoiceParameter_1', 'dynamicReferenceParameter_1', '1');
        const form1 = wrapper.querySelector('form')!;
        dialog.appendChild(form1);
        document.body.appendChild(dialog);

        runBrowserScript(cascadeScriptSource);
        runBrowserScript(dynamicRefScriptSource);
        (global as any).Behaviour.applySubtree(form1, true);
        (global as any).Behaviour.applySubtree(form1, true);
        runBrowserScript(cascadeScriptSource);
        runBrowserScript(dynamicRefScriptSource);
        await settle();

        expect(doUpdateCounts['cascade-1']).toBe(1);
        expect(doUpdateCounts['dynamic-1']).toBe(1);

        // Close first dialog and open a second dialog without re-executing the adjunct scripts.
        dialog.remove();
        const dialog2 = document.createElement('dialog');
        const wrapper2 = document.createElement('div');
        wrapper2.innerHTML = buildDialogHtml('cascadeChoiceParameter_2', 'dynamicReferenceParameter_2', '2');
        const form2 = wrapper2.querySelector('form')!;
        dialog2.appendChild(form2);
        document.body.appendChild(dialog2);

        (global as any).Behaviour.applySubtree(form2, true);
        await settle();

        expect(doUpdateCounts['cascade-2']).toBe(1);
        expect(doUpdateCounts['dynamic-2']).toBe(1);
        expect(options('action-2')).toEqual(['stage', 'skip']);
        expect(document.getElementById('formattedHtml_choice-parameter-2')!.innerHTML).toBe('summary:dev');
    });

    test('handles /null Stapler binding safely without passing null to renderer or locking Build', async () => {
        setReadyState('complete');
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            document.body.innerHTML = `
                <form name="parameters" class="jenkins-form">
                    <div name="parameter"><input type="hidden" name="name" value="landscape">
                        <div class="jenkins-select"><select name="value" class="jenkins-select__input">
                            <option value="dev" selected>dev</option></select></div></div>
                    <div id="action-1-spinner" class="ac-spinner"></div>
                    <div name="parameter" id="action-1" class="active-choice"><input type="hidden" name="name" value="action">
                        <div class="jenkins-select ac-ignore"><select name="value" class="jenkins-select__input">
                            <option value="fallback">fallback</option></select></div></div>
                    <span class="cascade-choice-parameter-data-holder"
                        data-proxy-name="nullCascadeProxy"
                        data-referenced-parameters="landscape"
                        data-param-name="action-1"
                        data-name="action"
                        data-filterable="false"
                        data-random-name="choice-parameter-action-1"
                        data-filter-length="1"></span>
                    <script src="/$stapler/bound/script/null?var=nullCascadeProxy&methods=doUpdate,getChoicesForUI"></script>
                    <div class="jenkins-buttons-row"><button id="build" class="jenkins-button jenkins-button--primary">Build</button></div>
                </form>`;

            runBrowserScript(cascadeScriptSource);
            (global as any).Behaviour.applySubtree(document.querySelector('form')!, true);
            await settle();

            expect(options('action-1')).toEqual(['fallback']);
            expect(UnoChoice.loadingGuard.failed).toBe(false);
            expect(build().disabled).toBe(false);
            expect(UnoChoice.cascadeParameters.length).toBe(0);
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('bound target is null'));
        } finally {
            warnSpy.mockRestore();
        }
    });

    test('finds matching proxy script in document when enclosing form has other Stapler scripts', async () => {
        setReadyState('complete');
        const outsideScript = document.createElement('script');
        outsideScript.src = '/jenkins/$stapler/bound/script/jenkins/$stapler/bound/cascade-1?var=outsideProxy&methods=doUpdate,getChoicesForUI';
        document.head.appendChild(outsideScript);

        const dialog = document.createElement('dialog');
        const wrapper = document.createElement('div');
        wrapper.innerHTML = `
            <form name="parameters" class="jenkins-form">
                <div name="parameter"><input type="hidden" name="name" value="landscape">
                    <div class="jenkins-select"><select name="value" class="jenkins-select__input">
                        <option value="dev" selected>dev</option><option value="prod">prod</option></select></div></div>
                <div id="action-1-spinner" class="ac-spinner"></div>
                <div name="parameter" id="action-1" class="active-choice"><input type="hidden" name="name" value="action">
                    <div class="jenkins-select ac-ignore"><select name="value" class="jenkins-select__input">
                        <option value="fallback">fallback</option></select></div></div>
                <span class="cascade-choice-parameter-data-holder"
                    data-proxy-name="outsideProxy"
                    data-referenced-parameters="landscape"
                    data-param-name="action-1"
                    data-name="action"
                    data-filterable="false"
                    data-random-name="choice-parameter-action-1"
                    data-filter-length="1"></span>
                <script src="/jenkins/$stapler/bound/script/jenkins/$stapler/bound/unrelated?var=otherProxy&methods=doUpdate"></script>
                <div class="jenkins-buttons-row"><button id="build" class="jenkins-button jenkins-button--primary">Build</button></div>
            </form>`;
        const form = wrapper.querySelector('form')!;
        dialog.appendChild(form);
        document.body.appendChild(dialog);

        runBrowserScript(cascadeScriptSource);
        (global as any).Behaviour.applySubtree(form, true);
        await settle();

        expect(doUpdateCounts['cascade-1']).toBe(1);
        expect(options('action-1')).toEqual(['stage', 'skip']);
        delete (window as any).outsideProxy;
    });

    test('distinguishes proxy names when one is a prefix of another', async () => {
        setReadyState('complete');
        document.body.innerHTML = `
            <form name="parameters" class="jenkins-form">
                <div name="parameter"><input type="hidden" name="name" value="landscape">
                    <div class="jenkins-select"><select name="value" class="jenkins-select__input">
                        <option value="dev" selected>dev</option></select></div></div>
                <div id="action-1-spinner" class="ac-spinner"></div>
                <div name="parameter" id="action-1" class="active-choice"><input type="hidden" name="name" value="action">
                    <div class="jenkins-select ac-ignore"><select name="value" class="jenkins-select__input">
                        <option value="fallback">fallback</option></select></div></div>
                <span class="cascade-choice-parameter-data-holder"
                    data-proxy-name="p_1"
                    data-referenced-parameters="landscape"
                    data-param-name="action-1"
                    data-name="action"
                    data-filterable="false"
                    data-random-name="choice-parameter-action-1"
                    data-filter-length="1"></span>
                <script src="/$stapler/bound/script/$stapler/bound/cascade-2?var=p_10&methods=doUpdate,getChoicesForUI"></script>
                <script src="/$stapler/bound/script/$stapler/bound/cascade-1?var=p_1&methods=doUpdate,getChoicesForUI"></script>
                <div class="jenkins-buttons-row"><button id="build" class="jenkins-button jenkins-button--primary">Build</button></div>
            </form>`;

        // Ensure p_10 points to cascade-2 while p_1 resolves strictly to cascade-1.
        backends['cascade-2'] = () => ['wrong-prefix-match'];

        runBrowserScript(cascadeScriptSource);
        (global as any).Behaviour.applySubtree(document.querySelector('form')!, true);
        await settle();

        expect(doUpdateCounts['cascade-1']).toBe(1);
        expect(doUpdateCounts['cascade-2']).toBeUndefined();
        expect(options('action-1')).toEqual(['stage', 'skip']);
        delete (window as any).p_1;
    });

    test('stops retrying when parameter holder is detached while waiting for its proxy', async () => {
        setReadyState('complete');
        const dialog = document.createElement('dialog');
        const wrapper = document.createElement('div');
        wrapper.innerHTML = `
            <form name="parameters" class="jenkins-form">
                <div name="parameter"><input type="hidden" name="name" value="landscape">
                    <div class="jenkins-select"><select name="value" class="jenkins-select__input">
                        <option value="dev" selected>dev</option></select></div></div>
                <div id="action-1-spinner" class="ac-spinner"></div>
                <div name="parameter" id="action-1" class="active-choice"><input type="hidden" name="name" value="action">
                    <div class="jenkins-select ac-ignore"><select name="value" class="jenkins-select__input">
                        <option value="fallback">fallback</option></select></div></div>
                <span class="cascade-choice-parameter-data-holder"
                    data-proxy-name="detachedProxy"
                    data-referenced-parameters="landscape"
                    data-param-name="action-1"
                    data-name="action"
                    data-filterable="false"
                    data-random-name="choice-parameter-action-1"
                    data-filter-length="1"></span>
            </form>`;
        const form = wrapper.querySelector('form')!;
        dialog.appendChild(form);
        document.body.appendChild(dialog);

        runBrowserScript(cascadeScriptSource);
        (global as any).Behaviour.applySubtree(form, true);

        // Close/detach dialog before proxy ever arrives.
        dialog.remove();
        await later(30);

        (window as any).detachedProxy = UnoChoice.makeStaplerProxy2('/bound/cascade-1', 'crumb', ['doUpdate', 'getChoicesForUI']);
        await later(50);
        await settle();

        expect(doUpdateCounts['cascade-1']).toBeUndefined();
        expect(UnoChoice.cascadeParameters.length).toBe(0);
        delete (window as any).detachedProxy;
    });

    test('handles proxy script load errors without leaking listeners or continuing retries', async () => {
        setReadyState('complete');
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const dialog = document.createElement('dialog');
            const wrapper = document.createElement('div');
            wrapper.innerHTML = `
                <form name="parameters" class="jenkins-form">
                    <div name="parameter"><input type="hidden" name="name" value="landscape">
                        <div class="jenkins-select"><select name="value" class="jenkins-select__input">
                            <option value="dev" selected>dev</option></select></div></div>
                    <div id="action-1-spinner" class="ac-spinner"></div>
                    <div name="parameter" id="action-1" class="active-choice"><input type="hidden" name="name" value="action">
                        <div class="jenkins-select ac-ignore"><select name="value" class="jenkins-select__input">
                            <option value="fallback">fallback</option></select></div></div>
                    <span class="cascade-choice-parameter-data-holder"
                        data-proxy-name="failingProxy"
                        data-referenced-parameters="landscape"
                        data-param-name="action-1"
                        data-name="action"
                        data-filterable="false"
                        data-random-name="choice-parameter-action-1"
                        data-filter-length="1"></span>
                    <script id="prefix-proxy-script" src="/deferred.js?var=failingProxyExtra"></script>
                    <script id="failing-proxy-script" src="/deferred.js?var=failingProxy"></script>
                </form>`;
            const form = wrapper.querySelector('form')!;
            dialog.appendChild(form);
            document.body.appendChild(dialog);

            const failingScript = document.getElementById('failing-proxy-script')!;
            const prefixScript = document.getElementById('prefix-proxy-script')!;
            const addSpy = jest.spyOn(failingScript, 'addEventListener');
            const removeSpy = jest.spyOn(failingScript, 'removeEventListener');
            const prefixAddSpy = jest.spyOn(prefixScript, 'addEventListener');

            runBrowserScript(cascadeScriptSource);
            (global as any).Behaviour.applySubtree(form, true);

            // Wait through multiple 20ms retry ticks to verify listeners are attached only once.
            await later(70);
            expect(prefixAddSpy).not.toHaveBeenCalled();
            expect(addSpy.mock.calls.filter(c => c[0] === 'load').length).toBe(1);
            expect(addSpy.mock.calls.filter(c => c[0] === 'error').length).toBe(1);

            failingScript.dispatchEvent(new Event('error'));
            expect(removeSpy.mock.calls.filter(c => c[0] === 'load').length).toBe(1);
            expect(removeSpy.mock.calls.filter(c => c[0] === 'error').length).toBe(1);
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to load Stapler proxy script'));

            // Setting the proxy after failure or re-running applySubtree does not initialize or retry.
            (window as any).failingProxy = UnoChoice.makeStaplerProxy2('/bound/cascade-1', 'crumb', ['doUpdate', 'getChoicesForUI']);
            (global as any).Behaviour.applySubtree(form, true);
            await later(40);
            await settle();

            expect(doUpdateCounts['cascade-1']).toBeUndefined();
            expect(options('action-1')).toEqual(['fallback']);
            delete (window as any).failingProxy;
        } finally {
            warnSpy.mockRestore();
        }
    });

    test('explicit /null Stapler binding skips renderer without crashing and marks holder initialized', async () => {
        setReadyState('complete');
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const renderSpy = jest.spyOn(UnoChoice, 'renderCascadeChoiceParameter');
        try {
            document.body.innerHTML = `
                <form name="parameters" class="jenkins-form">
                    <div name="parameter"><input type="hidden" name="name" value="landscape">
                        <div class="jenkins-select"><select name="value" class="jenkins-select__input">
                            <option value="dev" selected>dev</option></select></div></div>
                    <div id="action-1-spinner" class="ac-spinner"></div>
                    <div name="parameter" id="action-1" class="active-choice"><input type="hidden" name="name" value="action">
                        <div class="jenkins-select ac-ignore"><select name="value" class="jenkins-select__input">
                            <option value="fallback">fallback</option></select></div></div>
                    <span class="cascade-choice-parameter-data-holder"
                        data-proxy-name="explicitNullProxy"
                        data-referenced-parameters="landscape"
                        data-param-name="action-1"
                        data-name="action"
                        data-filterable="false"
                        data-random-name="choice-parameter-action-1"
                        data-filter-length="1"></span>
                    <script src="/$stapler/bound/script/null?var=explicitNullProxy&methods=doUpdate,getChoicesForUI"></script>
                    <div class="jenkins-buttons-row"><button id="build" class="jenkins-button jenkins-button--primary">Build</button></div>
                </form>`;

            const holder = document.querySelector<HTMLElement>('.cascade-choice-parameter-data-holder')!;
            runBrowserScript(cascadeScriptSource);
            (global as any).Behaviour.applySubtree(document.querySelector('form')!, true);
            await settle();

            expect(renderSpy).not.toHaveBeenCalled();
            expect(holder.dataset.acInitialized).toBe('true');
            expect(holder.dataset.acFailed).toBeUndefined();
            expect(options('action-1')).toEqual(['fallback']);
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('bound target is null'));
        } finally {
            renderSpy.mockRestore();
            warnSpy.mockRestore();
        }
    });

    test('continues waiting when global proxy is null without a bind script and initializes once script arrives', async () => {
        setReadyState('complete');
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            (window as any).delayedNullProxy = null;
            const dialog = document.createElement('dialog');
            const wrapper = document.createElement('div');
            wrapper.innerHTML = `
                <form name="parameters" class="jenkins-form">
                    <div name="parameter"><input type="hidden" name="name" value="landscape">
                        <div class="jenkins-select"><select name="value" class="jenkins-select__input">
                            <option value="dev" selected>dev</option></select></div></div>
                    <div id="action-1-spinner" class="ac-spinner"></div>
                    <div name="parameter" id="action-1" class="active-choice"><input type="hidden" name="name" value="action">
                        <div class="jenkins-select ac-ignore"><select name="value" class="jenkins-select__input">
                            <option value="fallback">fallback</option></select></div></div>
                    <span class="cascade-choice-parameter-data-holder"
                        data-proxy-name="delayedNullProxy"
                        data-referenced-parameters="landscape"
                        data-param-name="action-1"
                        data-name="action"
                        data-filterable="false"
                        data-random-name="choice-parameter-action-1"
                        data-filter-length="1"></span>
                    <div class="jenkins-buttons-row"><button id="build" class="jenkins-button jenkins-button--primary">Build</button></div>
                </form>`;
            const form = wrapper.querySelector('form')!;
            const holder = form.querySelector<HTMLElement>('.cascade-choice-parameter-data-holder')!;
            dialog.appendChild(form);
            document.body.appendChild(dialog);

            runBrowserScript(cascadeScriptSource);
            (global as any).Behaviour.applySubtree(form, true);
            await later(50);

            expect(holder.dataset.acInitialized).toBeUndefined();
            expect(holder.dataset.acFailed).toBeUndefined();
            expect(doUpdateCounts['cascade-1']).toBeUndefined();
            expect(options('action-1')).toEqual(['fallback']);
            expect(warnSpy).not.toHaveBeenCalled();

            const bindScript = document.createElement('script');
            bindScript.src = '/$stapler/bound/script/$stapler/bound/cascade-1?var=delayedNullProxy&methods=doUpdate,getChoicesForUI';
            form.appendChild(bindScript);
            await later(50);
            await settle();

            expect(holder.dataset.acInitialized).toBe('true');
            expect(doUpdateCounts['cascade-1']).toBe(1);
            expect(options('action-1')).toEqual(['stage', 'skip']);
        } finally {
            delete (window as any).delayedNullProxy;
            warnSpy.mockRestore();
        }
    });
});
