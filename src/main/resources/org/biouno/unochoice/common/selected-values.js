/*
 * Lists the checked values of a checkbox parameter in a box next to it (#1044).
 * The list is read from the checkboxes on the page, so it always shows what the build gets:
 * clicks fire "change", and the filter and cascade updates rebuild the boxes, which the observer sees.
 */
(function () {
    function selectedLabels(list) {
        return Array.from(list.querySelectorAll('input[type="checkbox"]:checked')).map((input) => {
            const label = input.parentElement ? input.parentElement.querySelector("label") : null;
            const text = label ? label.textContent : input.getAttribute("title") || input.value;
            return (text || "").trim();
        });
    }

    function render(box, labels) {
        const items = box.querySelector(".ac-selected-values__list");
        box.querySelector(".ac-selected-values__count").textContent = String(labels.length);
        items.textContent = "";
        if (labels.length === 0) {
            const empty = document.createElement("li");
            empty.className = "ac-selected-values__empty";
            empty.textContent = box.dataset.emptyText;
            items.appendChild(empty);
            return;
        }
        labels.forEach((text) => {
            const item = document.createElement("li");
            item.textContent = text;
            items.appendChild(item);
        });
    }

    function init(box) {
        const list = document.getElementById(`ecp_${box.dataset.randomName}`);
        if (!list) {
            return;
        }
        const refresh = () => render(box, selectedLabels(list));
        list.addEventListener("change", refresh);
        new MutationObserver(refresh).observe(list, { childList: true, subtree: true });
        refresh();
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = { selectedLabels, render, init };
    } else {
        window.addEventListener("DOMContentLoaded", () => {
            document.querySelectorAll(".ac-selected-values").forEach(init);
        });
    }
})();
