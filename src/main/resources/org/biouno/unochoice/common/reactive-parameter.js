/*
 * Shared reactive parameter bootstrap and bounded retry coordinator for
 * CascadeChoiceParameter and DynamicReferenceParameter (#1054).
 */
(function () {
    const RETRY_INTERVAL_MS = 20;
    const MAX_WAIT_ATTEMPTS = 500;
    const QUEUE_NAME = "__unoChoiceReactiveQueue";

    const existingState = window.UnoChoiceReactive;
    const state = existingState || {
        descriptorsBySelector: Object.create(null),
        selectors: [],
        pendingHolders: new WeakSet(),
        domReadyListenerAttached: false,
        register: null,
    };
    window.UnoChoiceReactive = state;

    function waitForReady(dataHolder, options) {
        if (state.pendingHolders.has(dataHolder)) {
            return;
        }
        state.pendingHolders.add(dataHolder);

        const wasConnectedAtStart = dataHolder.isConnected;
        let attempts = 0;
        let timerId = null;
        let listenedScript = null;
        let finished = false;

        function detachScriptListeners() {
            if (listenedScript) {
                listenedScript.removeEventListener("load", onScriptLoad);
                listenedScript.removeEventListener("error", onScriptError);
                listenedScript = null;
            }
        }

        function cleanup() {
            if (timerId !== null) {
                clearTimeout(timerId);
                timerId = null;
            }
            detachScriptListeners();
            state.pendingHolders.delete(dataHolder);
        }

        function attachScriptListeners() {
            if (listenedScript && !listenedScript.isConnected) {
                detachScriptListeners();
            }
            if (listenedScript) {
                return;
            }
            const scriptEl = options.findScript();
            if (scriptEl) {
                listenedScript = scriptEl;
                listenedScript.addEventListener("load", onScriptLoad);
                listenedScript.addEventListener("error", onScriptError);
            }
        }

        function checkReady(fromTimer) {
            if (finished) {
                return;
            }
            if (!dataHolder.isConnected && (wasConnectedAtStart || fromTimer)) {
                finished = true;
                cleanup();
                return;
            }
            const result = options.isReady();
            if (result !== undefined) {
                finished = true;
                cleanup();
                options.onSuccess(result);
                return;
            }
            if (fromTimer) {
                attempts += 1;
            }
            if (attempts >= MAX_WAIT_ATTEMPTS) {
                finished = true;
                cleanup();
                dataHolder.dataset.acFailed = "true";
                console.warn(options.timeoutMessage);
                return;
            }
            attachScriptListeners();
            if (timerId !== null) {
                clearTimeout(timerId);
            }
            timerId = setTimeout(() => {
                timerId = null;
                checkReady(true);
            }, RETRY_INTERVAL_MS);
        }

        function onScriptLoad() {
            checkReady(false);
        }

        function onScriptError() {
            if (finished) {
                return;
            }
            finished = true;
            cleanup();
            dataHolder.dataset.acFailed = "true";
            console.warn(options.errorMessage);
        }

        attachScriptListeners();
        timerId = setTimeout(() => {
            timerId = null;
            checkReady(true);
        }, RETRY_INTERVAL_MS);
    }

    function initHolder(dataHolder, descriptor) {
        if (!dataHolder || dataHolder.dataset.acInitialized === "true" || dataHolder.dataset.acFailed === "true") {
            return;
        }
        if (state.pendingHolders.has(dataHolder)) {
            return;
        }

        const { name, proxyName, referencedParameters } = dataHolder.dataset;
        if (referencedParameters === undefined || referencedParameters === null || referencedParameters.length === 0) {
            dataHolder.dataset.acInitialized = "true";
            console.log(`[${name}] - ${descriptor.logTag} - No parameters referenced!`);
            return;
        }

        if (typeof window.UnoChoice === "undefined") {
            const label = name || "unknown";
            waitForReady(dataHolder, {
                isReady: () => (typeof window.UnoChoice !== "undefined" ? true : undefined),
                findScript: () => document.querySelector('script[src*="UnoChoice.js"]'),
                onSuccess: () => initHolder(dataHolder, descriptor),
                timeoutMessage: `[${label}] - ${descriptor.behaviourId} - Timed out waiting for UnoChoice.js`,
                errorMessage: `[${label}] - ${descriptor.behaviourId} - Failed to load UnoChoice.js`,
            });
            return;
        }

        const finishWithProxy = proxy => {
            if (proxy === null) {
                dataHolder.dataset.acInitialized = "true";
                console.warn(`[${name}] - ${descriptor.logTag} - Missing Stapler proxy [${proxyName}] (bound target is null)`);
                return;
            }
            dataHolder.dataset.acInitialized = "true";
            const referencedParametersList = referencedParameters.split(",").map(val => val.trim());
            descriptor.render(dataHolder, referencedParametersList, proxy);
        };

        const initialProxy = window.UnoChoice.resolveStaplerProxy(proxyName, dataHolder);
        if (initialProxy !== undefined) {
            finishWithProxy(initialProxy);
            return;
        }

        waitForReady(dataHolder, {
            isReady: () => window.UnoChoice.resolveStaplerProxy(proxyName, dataHolder),
            findScript: () => {
                if (typeof window.UnoChoice.findStaplerBindScript !== "function") {
                    return null;
                }
                const match = window.UnoChoice.findStaplerBindScript(proxyName, dataHolder);
                return match ? match.script : null;
            },
            onSuccess: finishWithProxy,
            timeoutMessage: `[${name}] - ${descriptor.logTag} - Timed out waiting for Stapler proxy [${proxyName}]`,
            errorMessage: `[${name}] - ${descriptor.logTag} - Failed to load Stapler proxy script for [${proxyName}]`,
        });
    }

    function initDescriptor(descriptor) {
        document.querySelectorAll(descriptor.selector).forEach(holder => initHolder(holder, descriptor));
    }

    function initAll() {
        state.domReadyListenerAttached = false;
        state.selectors.forEach(selector => {
            initDescriptor(state.descriptorsBySelector[selector]);
        });
    }

    function attachDomContentLoaded() {
        if (state.domReadyListenerAttached) {
            return;
        }
        state.domReadyListenerAttached = true;
        window.addEventListener("DOMContentLoaded", initAll, { once: true });
    }

    function register(descriptor) {
        if (!descriptor || !descriptor.selector) {
            return;
        }
        state.descriptorsBySelector[descriptor.selector] = descriptor;
        if (state.selectors.indexOf(descriptor.selector) === -1) {
            state.selectors.push(descriptor.selector);
        }

        if (typeof Behaviour !== "undefined" && typeof Behaviour.specify === "function") {
            Behaviour.specify(descriptor.selector, descriptor.behaviourId, 0, holder => initHolder(holder, descriptor));
        }

        if (document.readyState === "loading") {
            attachDomContentLoaded();
        } else {
            initDescriptor(descriptor);
        }
    }

    state.register = register;

    if (Array.isArray(window[QUEUE_NAME]) && window[QUEUE_NAME].length > 0) {
        const queued = window[QUEUE_NAME].splice(0);
        queued.forEach(register);
    }
})();
