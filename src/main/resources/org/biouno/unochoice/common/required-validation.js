/*
 * required-validation.js
 *
 * Browser-side enforcement for Active Choices parameters marked as required.
 * Provides an inline error message and disables the form's primary submit button
 * when no value is selected. Server-side validation via hudson.model.Failure is
 * the authoritative gate; this script is a UX convenience only.
 */
(function () {
    "use strict";

    // Set of paramNames that are currently invalid.
    const invalidParams = new Set();

    function getSubmitButton(form) {
        if (!form) return null;
        return (
            form.querySelector('button[name="Submit"]') ||
            form.querySelector(".jenkins-button--primary")
        );
    }

    function setSubmitState(form) {
        const btn = getSubmitButton(form);
        if (!btn) return;
        btn.disabled = invalidParams.size > 0;
    }

    function hasSelection(container) {
        // Checkboxes use name="value". Radios use name="<param name>" and mirror the
        // selection into a hidden input, so they are matched by type instead of name.
        // Disabled inputs are skipped because the browser does not submit them.
        if (container.querySelector(
            'input[type="checkbox"][name="value"]:checked:not(:disabled), ' +
            'input[type="radio"]:checked:not(:disabled)'
        )) {
            return true;
        }
        // Single and multi select: any selected, enabled option with a non-blank value.
        for (const select of container.querySelectorAll('select[name="value"]')) {
            if (Array.from(select.selectedOptions).some((opt) => !opt.disabled && opt.value.trim() !== "")) {
                return true;
            }
        }
        return false;
    }

    function getOrCreateErrorEl(container, label) {
        const id = `ac-required-error-${container.id}`;
        let el = document.getElementById(id);
        if (!el) {
            el = document.createElement("div");
            el.id = id;
            el.className = "ac-required-error";
            el.style.cssText = "color:#cc0000;font-size:0.85em;margin-top:4px;display:none;";
            el.textContent = `⚠ “${label}” is required — please select at least one option.`;
            container.parentNode.insertBefore(el, container.nextSibling);
        }
        return el;
    }

    function validate(paramName, label, form) {
        const container = document.getElementById(paramName);
        if (!container) return;
        const errorEl = getOrCreateErrorEl(container, label);
        if (hasSelection(container)) {
            invalidParams.delete(paramName);
            errorEl.style.display = "none";
        } else {
            invalidParams.add(paramName);
            errorEl.style.display = "block";
        }
        setSubmitState(form);
    }

    function attachToContainer(paramName, label, form) {
        const container = document.getElementById(paramName);
        if (!container) return;

        // Event delegation on the container for interactive changes
        container.addEventListener("change", () => validate(paramName, label, form));

        // MutationObserver to handle cascade re-renders that replace inner DOM
        const observer = new MutationObserver(() => validate(paramName, label, form));
        observer.observe(container, { childList: true, subtree: true });

        // Initial state
        validate(paramName, label, form);
    }

    document.addEventListener("DOMContentLoaded", () => {
        document.querySelectorAll(".ac-required-data-holder").forEach((holder) => {
            const { paramName, paramLabel } = holder.dataset;
            if (!paramName) return;
            attachToContainer(paramName, paramLabel || paramName, holder.closest("form"));
        });
    });
}());
