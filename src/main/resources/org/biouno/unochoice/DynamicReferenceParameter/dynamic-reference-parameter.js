(function () {
    const SELECTOR = ".dynamic-reference-parameter-data-holder";
    const BEHAVIOUR_ID = "uno-choice-dynamic-reference-parameter";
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
            "dynamic-reference-parameter.js#querySelectorAll#forEach",
            (holder, referencedParametersList, proxy) => {
                const { name, paramName } = holder.dataset;
                window.UnoChoice.renderDynamicRenderParameter(
                    `#${paramName}`,
                    name,
                    paramName,
                    referencedParametersList,
                    proxy
                );

                // update spinner id
                const rootElmt = document.querySelector(`#${paramName}`);
                if (rootElmt) {
                    const divElmt = rootElmt.querySelector("div");
                    if (divElmt) {
                        const spinnerId = divElmt.id.split("_").pop();
                        const spinnerElmt = document.querySelector(`#${paramName}-spinner`);
                        if (spinnerElmt) {
                            spinnerElmt.setAttribute("id", spinnerId + "-spinner");
                        }
                    }
                }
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
