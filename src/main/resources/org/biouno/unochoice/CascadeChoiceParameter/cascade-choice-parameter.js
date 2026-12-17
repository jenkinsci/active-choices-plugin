(function () {
    const SELECTOR = ".cascade-choice-parameter-data-holder";
    const BEHAVIOUR_ID = "uno-choice-cascade-choice-parameter";
    const RETRY_INTERVAL_MS = 20;
    const MAX_WAIT_ATTEMPTS = 500;
    const waitingForUnoChoice = new WeakSet();

    function waitForUnoChoice(dataHolder) {
        if (waitingForUnoChoice.has(dataHolder)) {
            return;
        }
        waitingForUnoChoice.add(dataHolder);
        const wasConnectedAtStart = dataHolder.isConnected;
        let attempts = 0;
        let timerId = null;
        let listenedScript = null;
        let finished = false;

        function cleanup() {
            if (timerId !== null) {
                clearTimeout(timerId);
                timerId = null;
            }
            if (listenedScript) {
                listenedScript.removeEventListener("load", onScriptLoad);
                listenedScript.removeEventListener("error", onScriptError);
                listenedScript = null;
            }
            waitingForUnoChoice.delete(dataHolder);
        }

        function attachScriptListeners() {
            if (listenedScript) {
                return;
            }
            const scriptEl = document.querySelector('script[src*="UnoChoice.js"]');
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
            if (typeof window.UnoChoice !== "undefined") {
                finished = true;
                cleanup();
                initHolder(dataHolder);
                return;
            }
            if (fromTimer) {
                attempts += 1;
            }
            if (attempts >= MAX_WAIT_ATTEMPTS) {
                finished = true;
                cleanup();
                dataHolder.dataset.acFailed = "true";
                console.warn(`[${dataHolder.dataset.name || "unknown"}] - ${BEHAVIOUR_ID} - Timed out waiting for UnoChoice.js`);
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
            console.warn(`[${dataHolder.dataset.name || "unknown"}] - ${BEHAVIOUR_ID} - Failed to load UnoChoice.js`);
        }

        attachScriptListeners();
        timerId = setTimeout(() => {
            timerId = null;
            checkReady(true);
        }, RETRY_INTERVAL_MS);
    }

    function initHolder(dataHolder) {
        if (!dataHolder || dataHolder.dataset.acInitialized === "true" || dataHolder.dataset.acFailed === "true") {
            return;
        }
        if (typeof window.UnoChoice === "undefined") {
            waitForUnoChoice(dataHolder);
            return;
        }
        window.UnoChoice.initReactiveParameter(
            dataHolder,
            "cascade-choice-parameters.js#querySelectorAll#forEach",
            (holder, referencedParametersList, proxy) => {
                const { name, paramName, randomName } = holder.dataset;
                const filterable = holder.dataset.filterable === "true";
                const filterLength = parseInt(holder.dataset.filterLength, 10);

                window.UnoChoice.renderCascadeChoiceParameter(
                    `#${paramName}`,
                    filterable,
                    name,
                    randomName,
                    filterLength,
                    paramName,
                    referencedParametersList,
                    proxy
                );
            }
        );
    }

    function initAll() {
        document.querySelectorAll(SELECTOR).forEach(initHolder);
    }

    if (typeof Behaviour !== "undefined" && typeof Behaviour.specify === "function") {
        Behaviour.specify(SELECTOR, BEHAVIOUR_ID, 0, initHolder);
    }

    if (document.readyState === "loading") {
        window.addEventListener("DOMContentLoaded", initAll, { once: true });
    } else {
        initAll();
    }
})();
