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
    const reactiveScriptSource = fs.readFileSync(
        path.resolve(__dirname, '../../main/resources/org/biouno/unochoice/common/reactive-parameter.js'),
        'utf8'
    );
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

    function createScriptElement(src: string, id?: string): HTMLScriptElement {
        const script = document.createElement('script');
        script.setAttribute('src', src);
        if (id) {
            script.id = id;
        }
        return script;
    }

    function createSelectParameter(name: string, items: Array<{value: string; selected?: boolean}>): HTMLElement {
        const paramDiv = document.createElement('div');
        paramDiv.setAttribute('name', 'parameter');

        const hiddenName = document.createElement('input');
        hiddenName.type = 'hidden';
        hiddenName.name = 'name';
        hiddenName.value = name;

        const selectWrapper = document.createElement('div');
        selectWrapper.className = 'jenkins-select';

        const select = document.createElement('select');
        select.name = 'value';
        select.className = 'jenkins-select__input';
        items.forEach(item => {
            const option = document.createElement('option');
            option.value = item.value;
            option.textContent = item.value;
            if (item.selected) {
                option.selected = true;
            }
            select.appendChild(option);
        });

        selectWrapper.appendChild(select);
        paramDiv.append(hiddenName, selectWrapper);
        return paramDiv;
    }

    function createForm(): {form: HTMLFormElement; buttonRow: HTMLElement} {
        const form = document.createElement('form');
        form.name = 'parameters';
        form.className = 'jenkins-form';

        form.appendChild(createSelectParameter('landscape', [{value: 'dev', selected: true}, {value: 'prod'}]));

        const buttonRow = document.createElement('div');
        buttonRow.className = 'jenkins-buttons-row';
        const button = document.createElement('button');
        button.id = 'build';
        button.className = 'jenkins-button jenkins-button--primary';
        button.textContent = 'Build';
        buttonRow.appendChild(button);
        form.appendChild(buttonRow);

        return {form, buttonRow};
    }

    function appendBeforeButtons(form: HTMLFormElement, buttonRow: HTMLElement, nodes: Node[]) {
        nodes.forEach(node => form.insertBefore(node, buttonRow));
    }

    interface CascadeOptions {
        suffix: string;
        proxyName: string;
        referencedParameters?: string;
        bindSrc?: string | null;
        bindId?: string;
        includeSharedScripts?: boolean;
        unoChoiceScriptId?: string;
    }

    function appendCascadeParameter(
        form: HTMLFormElement,
        buttonRow: HTMLElement,
        opts: CascadeOptions
    ): HTMLSpanElement {
        const nodes: Node[] = [];

        const spinner = document.createElement('div');
        spinner.id = `action-${opts.suffix}-spinner`;
        spinner.className = 'ac-spinner';
        nodes.push(spinner);

        const paramDiv = createSelectParameter('action', [{value: 'fallback'}]);
        paramDiv.id = `action-${opts.suffix}`;
        paramDiv.classList.add('active-choice');
        paramDiv.querySelector('.jenkins-select')!.classList.add('ac-ignore');
        nodes.push(paramDiv);

        const holder = document.createElement('span');
        holder.className = 'cascade-choice-parameter-data-holder';
        holder.dataset.proxyName = opts.proxyName;
        holder.dataset.referencedParameters = opts.referencedParameters ?? 'landscape';
        holder.dataset.paramName = `action-${opts.suffix}`;
        holder.dataset.name = 'action';
        holder.dataset.filterable = 'false';
        holder.dataset.randomName = `choice-parameter-action-${opts.suffix}`;
        holder.dataset.filterLength = '1';
        nodes.push(holder);

        if (opts.includeSharedScripts !== false) {
            nodes.push(createScriptElement('/plugin/uno-choice/js/UnoChoice.js', opts.unoChoiceScriptId));
            nodes.push(createScriptElement('/adjuncts/reactive-parameter.js'));
        }
        nodes.push(createScriptElement('/adjuncts/cascade-choice-parameter.js'));

        if (opts.bindSrc !== null) {
            const bindSrc =
                opts.bindSrc ??
                `/$stapler/bound/script/$stapler/bound/cascade-${opts.suffix}?var=${opts.proxyName}&methods=doUpdate,getChoicesForUI`;
            nodes.push(createScriptElement(bindSrc, opts.bindId));
        }

        appendBeforeButtons(form, buttonRow, nodes);
        return holder;
    }

    interface DynamicOptions {
        suffix: string;
        proxyName: string;
        referencedParameters?: string;
        bindSrc?: string | null;
        bindId?: string;
        includeSharedScripts?: boolean;
        unoChoiceScriptId?: string;
    }

    function appendDynamicParameter(
        form: HTMLFormElement,
        buttonRow: HTMLElement,
        opts: DynamicOptions
    ): HTMLSpanElement {
        const nodes: Node[] = [];

        const spinner = document.createElement('div');
        spinner.id = `summary-${opts.suffix}-spinner`;
        spinner.className = 'ac-spinner';
        nodes.push(spinner);

        const paramDiv = document.createElement('div');
        paramDiv.setAttribute('name', 'parameter');
        paramDiv.id = `summary-${opts.suffix}`;
        const hiddenName = document.createElement('input');
        hiddenName.type = 'hidden';
        hiddenName.name = 'name';
        hiddenName.value = 'summary';
        const formattedHtml = document.createElement('div');
        formattedHtml.id = `formattedHtml_choice-parameter-${opts.suffix}`;
        formattedHtml.textContent = 'fallback-html';
        paramDiv.append(hiddenName, formattedHtml);
        nodes.push(paramDiv);

        const holder = document.createElement('span');
        holder.className = 'dynamic-reference-parameter-data-holder';
        holder.dataset.proxyName = opts.proxyName;
        holder.dataset.referencedParameters = opts.referencedParameters ?? 'landscape';
        holder.dataset.paramName = `summary-${opts.suffix}`;
        holder.dataset.name = 'summary';
        nodes.push(holder);

        if (opts.includeSharedScripts) {
            nodes.push(createScriptElement('/plugin/uno-choice/js/UnoChoice.js', opts.unoChoiceScriptId));
            nodes.push(createScriptElement('/adjuncts/reactive-parameter.js'));
        }
        nodes.push(createScriptElement('/adjuncts/dynamic-reference-parameter.js'));
        if (opts.bindSrc !== null) {
            const bindSrc =
                opts.bindSrc ??
                `/$stapler/bound/script/$stapler/bound/dynamic-${opts.suffix}?var=${opts.proxyName}&methods=doUpdate,getChoicesAsStringForUI`;
            nodes.push(createScriptElement(bindSrc, opts.bindId));
        }

        appendBeforeButtons(form, buttonRow, nodes);
        return holder;
    }

    function buildDialogForm(cascadeProxyName: string, dynamicProxyName: string, suffix: string): HTMLFormElement {
        const {form, buttonRow} = createForm();
        appendCascadeParameter(form, buttonRow, {suffix, proxyName: cascadeProxyName});
        appendDynamicParameter(form, buttonRow, {suffix, proxyName: dynamicProxyName});
        return form;
    }

    function mountDialog(form: HTMLFormElement): HTMLDialogElement {
        const dialog = document.createElement('dialog');
        dialog.className = 'jenkins-dialog';
        dialog.appendChild(form);
        document.body.appendChild(dialog);
        return dialog;
    }

    function runBrowserScript(source: string) {
        // Indirect eval executes in Jest's JSDOM global scope where window, document, and Behaviour reside.
        (0, eval)(source);
    }

    function runAllReactiveScripts(sharedFirst = true) {
        if (sharedFirst) {
            runBrowserScript(reactiveScriptSource);
            runBrowserScript(cascadeScriptSource);
            runBrowserScript(dynamicRefScriptSource);
        } else {
            runBrowserScript(cascadeScriptSource);
            runBrowserScript(dynamicRefScriptSource);
            runBrowserScript(reactiveScriptSource);
        }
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
        delete (window as any).UnoChoiceReactive;
        delete (window as any).__unoChoiceReactiveQueue;
        delete (window as any).cascadeChoiceParameter_1;
        delete (window as any).dynamicReferenceParameter_1;
        delete (window as any).cascadeChoiceParameter_2;
        delete (window as any).dynamicReferenceParameter_2;
    });

    test('initializes both reactive parameter types on classic page load (DOMContentLoaded)', async () => {
        setReadyState('loading');
        document.body.appendChild(buildDialogForm('cascadeChoiceParameter_1', 'dynamicReferenceParameter_1', '1'));

        runAllReactiveScripts(true);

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
        const form = buildDialogForm('cascadeChoiceParameter_1', 'dynamicReferenceParameter_1', '1');
        mountDialog(form);

        // Even if Jenkins core's bind.js already ran with non-Promise makeStaplerProxy,
        // resolveStaplerProxy builds a makeStaplerProxy2 instance from the <script src> tag.
        (window as any).cascadeChoiceParameter_1 = (window as any).makeStaplerProxy();
        (window as any).dynamicReferenceParameter_1 = (window as any).makeStaplerProxy();

        runAllReactiveScripts(true);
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

    test('initializes both reactive parameter types when parameter scripts execute before shared reactive script', async () => {
        setReadyState('complete');
        const form = buildDialogForm('cascadeChoiceParameter_1', 'dynamicReferenceParameter_1', '1');
        mountDialog(form);

        runAllReactiveScripts(false);
        (global as any).Behaviour.applySubtree(form, true);
        await settle();

        expect(options('action-1')).toEqual(['stage', 'skip']);
        expect(document.getElementById('formattedHtml_choice-parameter-1')!.innerHTML).toBe('summary:dev');
    });

    test('initializes when UnoChoice and proxy scripts become available after Behaviour.applySubtree', async () => {
        setReadyState('complete');
        const {form, buttonRow} = createForm();
        appendCascadeParameter(form, buttonRow, {
            suffix: '1',
            proxyName: 'deferredCascadeProxy',
            bindSrc: null,
            unoChoiceScriptId: 'unochoice-script',
        });
        appendDynamicParameter(form, buttonRow, {
            suffix: '1',
            proxyName: 'deferredDynamicProxy',
            bindSrc: null,
        });
        mountDialog(form);

        // Simulate UnoChoice.js not yet loaded when adjuncts and Behaviour.applySubtree execute.
        delete (window as any).UnoChoice;
        runAllReactiveScripts(true);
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
        const form1 = buildDialogForm('cascadeChoiceParameter_1', 'dynamicReferenceParameter_1', '1');
        const dialog1 = mountDialog(form1);

        runAllReactiveScripts(true);
        (global as any).Behaviour.applySubtree(form1, true);
        (global as any).Behaviour.applySubtree(form1, true);
        runAllReactiveScripts(true);
        await settle();

        expect(doUpdateCounts['cascade-1']).toBe(1);
        expect(doUpdateCounts['dynamic-1']).toBe(1);

        // Close first dialog and open a second dialog (both without and with re-running adjuncts).
        dialog1.remove();
        const form2 = buildDialogForm('cascadeChoiceParameter_2', 'dynamicReferenceParameter_2', '2');
        mountDialog(form2);

        (global as any).Behaviour.applySubtree(form2, true);
        runAllReactiveScripts(true);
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
            const {form, buttonRow} = createForm();
            appendCascadeParameter(form, buttonRow, {
                suffix: '1',
                proxyName: 'nullCascadeProxy',
                bindSrc: '/$stapler/bound/script/null?var=nullCascadeProxy&methods=doUpdate,getChoicesForUI',
                includeSharedScripts: false,
            });
            document.body.appendChild(form);

            runBrowserScript(reactiveScriptSource);
            runBrowserScript(cascadeScriptSource);
            (global as any).Behaviour.applySubtree(form, true);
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
        document.head.appendChild(
            createScriptElement('/jenkins/$stapler/bound/script/jenkins/$stapler/bound/cascade-1?var=outsideProxy&methods=doUpdate,getChoicesForUI')
        );

        const {form, buttonRow} = createForm();
        appendCascadeParameter(form, buttonRow, {
            suffix: '1',
            proxyName: 'outsideProxy',
            bindSrc: '/jenkins/$stapler/bound/script/jenkins/$stapler/bound/unrelated?var=otherProxy&methods=doUpdate',
            includeSharedScripts: false,
        });
        mountDialog(form);

        runBrowserScript(reactiveScriptSource);
        runBrowserScript(cascadeScriptSource);
        (global as any).Behaviour.applySubtree(form, true);
        await settle();

        expect(doUpdateCounts['cascade-1']).toBe(1);
        expect(options('action-1')).toEqual(['stage', 'skip']);
        delete (window as any).outsideProxy;
    });

    test('distinguishes proxy names when one is a prefix of another', async () => {
        setReadyState('complete');
        const {form, buttonRow} = createForm();
        appendCascadeParameter(form, buttonRow, {
            suffix: '1',
            proxyName: 'p_1',
            bindSrc: '/$stapler/bound/script/$stapler/bound/cascade-2?var=p_10&methods=doUpdate,getChoicesForUI',
            includeSharedScripts: false,
        });
        appendBeforeButtons(form, buttonRow, [
            createScriptElement('/$stapler/bound/script/$stapler/bound/cascade-1?var=p_1&methods=doUpdate,getChoicesForUI'),
        ]);
        document.body.appendChild(form);

        // Ensure p_10 points to cascade-2 while p_1 resolves strictly to cascade-1.
        backends['cascade-2'] = () => ['wrong-prefix-match'];

        runBrowserScript(reactiveScriptSource);
        runBrowserScript(cascadeScriptSource);
        (global as any).Behaviour.applySubtree(form, true);
        await settle();

        expect(doUpdateCounts['cascade-1']).toBe(1);
        expect(doUpdateCounts['cascade-2']).toBeUndefined();
        expect(options('action-1')).toEqual(['stage', 'skip']);
        delete (window as any).p_1;
    });

    test('stops retrying when parameter holder is detached while waiting and allows reinitialization if reinserted', async () => {
        setReadyState('complete');
        const {form, buttonRow} = createForm();
        const holder = appendCascadeParameter(form, buttonRow, {
            suffix: '1',
            proxyName: 'detachedProxy',
            bindSrc: null,
            includeSharedScripts: false,
        });
        const dialog = mountDialog(form);

        runBrowserScript(reactiveScriptSource);
        runBrowserScript(cascadeScriptSource);
        (global as any).Behaviour.applySubtree(form, true);

        // Close/detach dialog before proxy arrives.
        dialog.remove();
        await later(30);

        (window as any).detachedProxy = UnoChoice.makeStaplerProxy2('/bound/cascade-1', 'crumb', ['doUpdate', 'getChoicesForUI']);
        await later(50);
        await settle();

        expect(doUpdateCounts['cascade-1']).toBeUndefined();
        expect(UnoChoice.cascadeParameters.length).toBe(0);
        expect(holder.dataset.acInitialized).toBeUndefined();
        expect(holder.dataset.acFailed).toBeUndefined();

        // Reinserting the holder and applying behaviour should now initialize normally.
        document.body.appendChild(dialog);
        (global as any).Behaviour.applySubtree(form, true);
        await settle();

        expect(doUpdateCounts['cascade-1']).toBe(1);
        expect(options('action-1')).toEqual(['stage', 'skip']);
        delete (window as any).detachedProxy;
    });

    test('handles UnoChoice.js script load errors without leaking listeners or continuing retries', async () => {
        setReadyState('complete');
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const {form, buttonRow} = createForm();
            const holder = appendCascadeParameter(form, buttonRow, {
                suffix: '1',
                proxyName: 'cascadeChoiceParameter_1',
                unoChoiceScriptId: 'failing-unochoice-script',
            });
            mountDialog(form);

            const unoScript = document.getElementById('failing-unochoice-script')!;
            const addSpy = jest.spyOn(unoScript, 'addEventListener');
            const removeSpy = jest.spyOn(unoScript, 'removeEventListener');

            delete (window as any).UnoChoice;
            runBrowserScript(reactiveScriptSource);
            runBrowserScript(cascadeScriptSource);
            (global as any).Behaviour.applySubtree(form, true);

            await later(50);
            expect(addSpy.mock.calls.filter(c => c[0] === 'load').length).toBe(1);
            expect(addSpy.mock.calls.filter(c => c[0] === 'error').length).toBe(1);

            unoScript.dispatchEvent(new Event('error'));
            expect(removeSpy.mock.calls.filter(c => c[0] === 'load').length).toBe(1);
            expect(removeSpy.mock.calls.filter(c => c[0] === 'error').length).toBe(1);
            expect(holder.dataset.acFailed).toBe('true');
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to load UnoChoice.js'));

            (window as any).UnoChoice = UnoChoice;
            (global as any).Behaviour.applySubtree(form, true);
            await later(40);
            await settle();

            expect(doUpdateCounts['cascade-1']).toBeUndefined();
            expect(options('action-1')).toEqual(['fallback']);
        } finally {
            warnSpy.mockRestore();
        }
    });

    test('handles proxy script load errors without leaking listeners or continuing retries', async () => {
        setReadyState('complete');
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const {form, buttonRow} = createForm();
            appendCascadeParameter(form, buttonRow, {
                suffix: '1',
                proxyName: 'failingProxy',
                bindSrc: '/deferred.js?var=failingProxy',
                bindId: 'failing-proxy-script',
                includeSharedScripts: false,
            });
            appendBeforeButtons(form, buttonRow, [
                createScriptElement('/deferred.js?var=failingProxyExtra', 'prefix-proxy-script'),
            ]);
            mountDialog(form);

            const failingScript = document.getElementById('failing-proxy-script')!;
            const prefixScript = document.getElementById('prefix-proxy-script')!;
            const addSpy = jest.spyOn(failingScript, 'addEventListener');
            const removeSpy = jest.spyOn(failingScript, 'removeEventListener');
            const prefixAddSpy = jest.spyOn(prefixScript, 'addEventListener');

            runBrowserScript(reactiveScriptSource);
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

    test('stops retrying and cleans up listeners when proxy wait reaches max attempts', () => {
        setReadyState('complete');
        jest.useFakeTimers();
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const {form, buttonRow} = createForm();
            const holder = appendCascadeParameter(form, buttonRow, {
                suffix: '1',
                proxyName: 'neverReadyProxy',
                bindSrc: '/deferred.js?var=neverReadyProxy',
                bindId: 'never-ready-proxy-script',
                includeSharedScripts: false,
            });
            mountDialog(form);

            const scriptEl = document.getElementById('never-ready-proxy-script')!;
            const removeSpy = jest.spyOn(scriptEl, 'removeEventListener');

            runBrowserScript(reactiveScriptSource);
            runBrowserScript(cascadeScriptSource);
            (global as any).Behaviour.applySubtree(form, true);

            jest.advanceTimersByTime(10000);

            expect(holder.dataset.acFailed).toBe('true');
            expect(holder.dataset.acInitialized).toBeUndefined();
            expect(removeSpy.mock.calls.filter(c => c[0] === 'load').length).toBe(1);
            expect(removeSpy.mock.calls.filter(c => c[0] === 'error').length).toBe(1);
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Timed out waiting for Stapler proxy [neverReadyProxy]'));
        } finally {
            warnSpy.mockRestore();
            jest.useRealTimers();
        }
    });

    test('explicit /null Stapler binding skips renderer without crashing and marks holder initialized', async () => {
        setReadyState('complete');
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const renderSpy = jest.spyOn(UnoChoice, 'renderCascadeChoiceParameter');
        try {
            const {form, buttonRow} = createForm();
            const holder = appendCascadeParameter(form, buttonRow, {
                suffix: '1',
                proxyName: 'explicitNullProxy',
                bindSrc: '/$stapler/bound/script/null?var=explicitNullProxy&methods=doUpdate,getChoicesForUI',
                includeSharedScripts: false,
            });
            document.body.appendChild(form);

            runBrowserScript(reactiveScriptSource);
            runBrowserScript(cascadeScriptSource);
            (global as any).Behaviour.applySubtree(form, true);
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
            const {form, buttonRow} = createForm();
            const holder = appendCascadeParameter(form, buttonRow, {
                suffix: '1',
                proxyName: 'delayedNullProxy',
                bindSrc: null,
                includeSharedScripts: false,
            });
            mountDialog(form);

            runBrowserScript(reactiveScriptSource);
            runBrowserScript(cascadeScriptSource);
            (global as any).Behaviour.applySubtree(form, true);
            await later(50);

            expect(holder.dataset.acInitialized).toBeUndefined();
            expect(holder.dataset.acFailed).toBeUndefined();
            expect(doUpdateCounts['cascade-1']).toBeUndefined();
            expect(options('action-1')).toEqual(['fallback']);
            expect(warnSpy).not.toHaveBeenCalled();

            form.appendChild(
                createScriptElement('/$stapler/bound/script/$stapler/bound/cascade-1?var=delayedNullProxy&methods=doUpdate,getChoicesForUI')
            );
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

    test('marks both reactive parameter types initialized without rendering when data-referenced-parameters is empty', async () => {
        setReadyState('complete');
        const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
        const cascadeRenderSpy = jest.spyOn(UnoChoice, 'renderCascadeChoiceParameter');
        const dynamicRenderSpy = jest.spyOn(UnoChoice, 'renderDynamicRenderParameter');
        try {
            const {form, buttonRow} = createForm();
            const cascadeHolder = appendCascadeParameter(form, buttonRow, {
                suffix: '1',
                proxyName: 'emptyRefCascade',
                referencedParameters: '',
            });
            const dynamicHolder = appendDynamicParameter(form, buttonRow, {
                suffix: '1',
                proxyName: 'emptyRefDynamic',
                referencedParameters: '',
            });
            mountDialog(form);

            runAllReactiveScripts(true);
            (global as any).Behaviour.applySubtree(form, true);
            await settle();

            expect(cascadeHolder.dataset.acInitialized).toBe('true');
            expect(cascadeHolder.dataset.acFailed).toBeUndefined();
            expect(dynamicHolder.dataset.acInitialized).toBe('true');
            expect(dynamicHolder.dataset.acFailed).toBeUndefined();
            expect(cascadeRenderSpy).not.toHaveBeenCalled();
            expect(dynamicRenderSpy).not.toHaveBeenCalled();
            expect(doUpdateCounts['cascade-1']).toBeUndefined();
            expect(doUpdateCounts['dynamic-1']).toBeUndefined();
            expect(options('action-1')).toEqual(['fallback']);
            expect(document.getElementById('formattedHtml_choice-parameter-1')!.innerHTML).toBe('fallback-html');
            expect(UnoChoice.loadingGuard.failed).toBe(false);
            expect(build().disabled).toBe(false);
            expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('No parameters referenced!'));
        } finally {
            dynamicRenderSpy.mockRestore();
            cascadeRenderSpy.mockRestore();
            logSpy.mockRestore();
        }
    });

    test('stops retrying and cleans up when UnoChoice.js wait reaches max attempts', () => {
        setReadyState('complete');
        jest.useFakeTimers();
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const renderSpy = jest.spyOn(UnoChoice, 'renderCascadeChoiceParameter');
        try {
            const {form, buttonRow} = createForm();
            const holder = appendCascadeParameter(form, buttonRow, {
                suffix: '1',
                proxyName: 'cascadeChoiceParameter_1',
                unoChoiceScriptId: 'timeout-unochoice-script',
            });
            mountDialog(form);

            const unoScript = document.getElementById('timeout-unochoice-script')!;
            delete (window as any).UnoChoice;
            runBrowserScript(reactiveScriptSource);
            runBrowserScript(cascadeScriptSource);
            (global as any).Behaviour.applySubtree(form, true);

            jest.advanceTimersByTime(10000);

            expect(holder.dataset.acFailed).toBe('true');
            expect(holder.dataset.acInitialized).toBeUndefined();
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Timed out waiting for UnoChoice.js'));

            // Restoring UnoChoice, firing stale script load events, or re-applying Behaviour does not initialize.
            (window as any).UnoChoice = UnoChoice;
            unoScript.dispatchEvent(new Event('load'));
            (global as any).Behaviour.applySubtree(form, true);
            jest.advanceTimersByTime(100);

            expect(renderSpy).not.toHaveBeenCalled();
            expect(doUpdateCounts['cascade-1']).toBeUndefined();
            expect(options('action-1')).toEqual(['fallback']);
        } finally {
            (window as any).UnoChoice = UnoChoice;
            renderSpy.mockRestore();
            warnSpy.mockRestore();
            jest.useRealTimers();
        }
    });

    test('initializes once on classic DOMContentLoaded when parameter scripts execute before shared reactive script', async () => {
        setReadyState('loading');
        const form = buildDialogForm('cascadeChoiceParameter_1', 'dynamicReferenceParameter_1', '1');
        document.body.appendChild(form);

        runAllReactiveScripts(false);

        expect(options('action-1')).toEqual(['fallback']);
        expect(document.getElementById('formattedHtml_choice-parameter-1')!.innerHTML).toBe('fallback-html');
        expect(doUpdateCounts['cascade-1']).toBeUndefined();
        expect(doUpdateCounts['dynamic-1']).toBeUndefined();

        setReadyState('complete');
        window.dispatchEvent(new Event('DOMContentLoaded'));
        (global as any).Behaviour.applySubtree(document.body, true);
        await settle();

        expect(doUpdateCounts['cascade-1']).toBe(1);
        expect(doUpdateCounts['dynamic-1']).toBe(1);
        expect(options('action-1')).toEqual(['stage', 'skip']);
        expect(document.getElementById('formattedHtml_choice-parameter-1')!.innerHTML).toBe('summary:dev');
    });

    test('handles DynamicReferenceParameter proxy script load errors without retrying or initializing', async () => {
        setReadyState('complete');
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const renderSpy = jest.spyOn(UnoChoice, 'renderDynamicRenderParameter');
        try {
            const {form, buttonRow} = createForm();
            const holder = appendDynamicParameter(form, buttonRow, {
                suffix: '1',
                proxyName: 'failingDynamicProxy',
                bindSrc: '/deferred.js?var=failingDynamicProxy',
                bindId: 'failing-dynamic-script',
                includeSharedScripts: true,
            });
            mountDialog(form);

            const failingScript = document.getElementById('failing-dynamic-script')!;
            runBrowserScript(reactiveScriptSource);
            runBrowserScript(dynamicRefScriptSource);
            (global as any).Behaviour.applySubtree(form, true);

            failingScript.dispatchEvent(new Event('error'));
            expect(holder.dataset.acFailed).toBe('true');
            expect(holder.dataset.acInitialized).toBeUndefined();
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to load Stapler proxy script'));

            (window as any).failingDynamicProxy = UnoChoice.makeStaplerProxy2('/bound/dynamic-1', 'crumb', ['doUpdate', 'getChoicesAsStringForUI']);
            failingScript.dispatchEvent(new Event('load'));
            (global as any).Behaviour.applySubtree(form, true);
            await settle();

            expect(renderSpy).not.toHaveBeenCalled();
            expect(doUpdateCounts['dynamic-1']).toBeUndefined();
            expect(document.getElementById('formattedHtml_choice-parameter-1')!.innerHTML).toBe('fallback-html');
        } finally {
            delete (window as any).failingDynamicProxy;
            renderSpy.mockRestore();
            warnSpy.mockRestore();
        }
    });

    test('handles DynamicReferenceParameter explicit /null Stapler binding safely without invoking renderer', async () => {
        setReadyState('complete');
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const renderSpy = jest.spyOn(UnoChoice, 'renderDynamicRenderParameter');
        try {
            const {form, buttonRow} = createForm();
            const holder = appendDynamicParameter(form, buttonRow, {
                suffix: '1',
                proxyName: 'nullDynamicProxy',
                bindSrc: '/$stapler/bound/script/null?var=nullDynamicProxy&methods=doUpdate,getChoicesAsStringForUI',
                includeSharedScripts: true,
            });
            document.body.appendChild(form);

            runBrowserScript(reactiveScriptSource);
            runBrowserScript(dynamicRefScriptSource);
            (global as any).Behaviour.applySubtree(form, true);
            await settle();

            expect(renderSpy).not.toHaveBeenCalled();
            expect(holder.dataset.acInitialized).toBe('true');
            expect(holder.dataset.acFailed).toBeUndefined();
            expect(document.getElementById('formattedHtml_choice-parameter-1')!.innerHTML).toBe('fallback-html');
            expect(UnoChoice.loadingGuard.failed).toBe(false);
            expect(build().disabled).toBe(false);
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('bound target is null'));
        } finally {
            renderSpy.mockRestore();
            warnSpy.mockRestore();
        }
    });

    test('cleans up DynamicReferenceParameter wait on detachment and initializes once when reinserted', async () => {
        setReadyState('complete');
        jest.useFakeTimers();
        try {
            const {form, buttonRow} = createForm();
            const holder = appendDynamicParameter(form, buttonRow, {
                suffix: '1',
                proxyName: 'detachedDynamicProxy',
                bindSrc: null,
                includeSharedScripts: true,
            });
            const dialog = mountDialog(form);

            runBrowserScript(reactiveScriptSource);
            runBrowserScript(dynamicRefScriptSource);
            (global as any).Behaviour.applySubtree(form, true);

            dialog.remove();
            (window as any).detachedDynamicProxy = UnoChoice.makeStaplerProxy2('/bound/dynamic-1', 'crumb', ['doUpdate', 'getChoicesAsStringForUI']);
            jest.advanceTimersByTime(100);

            expect(holder.dataset.acInitialized).toBeUndefined();
            expect(holder.dataset.acFailed).toBeUndefined();
            expect(doUpdateCounts['dynamic-1']).toBeUndefined();
            expect(form.querySelector('#formattedHtml_choice-parameter-1')!.innerHTML).toBe('fallback-html');

            jest.useRealTimers();
            document.body.appendChild(dialog);
            (global as any).Behaviour.applySubtree(form, true);
            (global as any).Behaviour.applySubtree(form, true);
            await settle();

            expect(holder.dataset.acInitialized).toBe('true');
            expect(doUpdateCounts['dynamic-1']).toBe(1);
            expect(document.getElementById('formattedHtml_choice-parameter-1')!.innerHTML).toBe('summary:dev');
            expect(document.getElementById('choice-parameter-1-spinner')).not.toBeNull();
        } finally {
            jest.useRealTimers();
            delete (window as any).detachedDynamicProxy;
        }
    });
});
