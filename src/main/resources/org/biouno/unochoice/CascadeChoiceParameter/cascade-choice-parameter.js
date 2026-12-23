// @include org.biouno.unochoice.common.reactive-parameter
(function () {
    const descriptor = {
        selector: ".cascade-choice-parameter-data-holder",
        behaviourId: "uno-choice-cascade-choice-parameter",
        logTag: "cascade-choice-parameters.js#querySelectorAll#forEach",
        render: (holder, referencedParametersList, proxy) => {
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
        },
    };

    if (window.UnoChoiceReactive && typeof window.UnoChoiceReactive.register === "function") {
        window.UnoChoiceReactive.register(descriptor);
    } else {
        (window.__unoChoiceReactiveQueue = window.__unoChoiceReactiveQueue || []).push(descriptor);
    }
})();
