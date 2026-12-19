// @include org.biouno.unochoice.common.reactive-parameter
(function () {
    const descriptor = {
        selector: ".dynamic-reference-parameter-data-holder",
        behaviourId: "uno-choice-dynamic-reference-parameter",
        logTag: "dynamic-reference-parameter.js#querySelectorAll#forEach",
        render: (holder, referencedParametersList, proxy) => {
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
        },
    };

    if (window.UnoChoiceReactive && typeof window.UnoChoiceReactive.register === "function") {
        window.UnoChoiceReactive.register(descriptor);
    } else {
        (window.__unoChoiceReactiveQueue = window.__unoChoiceReactiveQueue || []).push(descriptor);
    }
})();
