/*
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

package org.biouno.unochoice.github_505;

import hudson.model.FreeStyleProject;
import hudson.model.ParametersDefinitionProperty;
import org.biouno.unochoice.BaseUiTest;
import org.biouno.unochoice.CascadeChoiceParameter;
import org.biouno.unochoice.DynamicReferenceParameter;
import org.biouno.unochoice.model.GroovyScript;
import org.jenkinsci.plugins.scriptsecurity.sandbox.groovy.SecureGroovyScript;
import org.jenkinsci.plugins.scriptsecurity.scripts.ScriptApproval;
import org.jenkinsci.plugins.scriptsecurity.scripts.languages.GroovyLanguage;
import org.junit.jupiter.api.Test;
import org.jvnet.hudson.test.Issue;
import org.jvnet.hudson.test.junit.jupiter.WithJenkins;
import org.openqa.selenium.By;
import org.openqa.selenium.WebElement;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Tests that formatted hidden HTML values remain hidden on the build page.
 */
@Issue("GH-505")
@WithJenkins
public class TestFormattedHiddenHTMLStaysHidden extends BaseUiTest {

    private static final String PARAMETER_NAME = "a hidden";

    private static final String SCRIPT = "return \"<input name='value' value='hello' class='setting-input' type='text'>\"";

    @Test
    void testFormattedHiddenHtmlStaysHidden() throws Exception {

        ScriptApproval.get().preapprove(SCRIPT, GroovyLanguage.get());

        GroovyScript groovyScript = new GroovyScript(
                new SecureGroovyScript(SCRIPT, false, null),
                new SecureGroovyScript("return ''", false, null)
        );

        DynamicReferenceParameter parameter = new DynamicReferenceParameter(
                PARAMETER_NAME,
                "",
                UUID.randomUUID().toString(),
                groovyScript,
                CascadeChoiceParameter.ELEMENT_TYPE_FORMATTED_HIDDEN_HTML,
                "",
                false
        );

        FreeStyleProject project = j.createFreeStyleProject("formatted-hidden-html");
        project.addProperty(new ParametersDefinitionProperty(parameter));

        driver.get(j.getURL().toExternalForm() + project.getUrl() + "build?delay=0sec");
        waitLoadingMessage();

        WebElement parameterNameInput = wait.until(d -> d.findElement(By.cssSelector(
                "div[name='parameter'] > input[name='name'][value='" + PARAMETER_NAME + "']")));
        WebElement parameterContainer = parameterNameInput.findElement(By.xpath("./.."));
        String aClass = parameterContainer.getDomAttribute("class");
        assert aClass != null;
        assertTrue(aClass.contains("hidden_uno_choice_parameter"));

        WebElement valueElement = wait.until(d -> {
            var valueElements = parameterContainer.findElements(By.cssSelector("input.setting-input[name='value']"));
            return valueElements.isEmpty() ? null : valueElements.get(0);
        });
        assertEquals("hello", valueElement.getDomAttribute("value"));
        assertFalse(valueElement.isDisplayed(), "The formatted hidden HTML value should not be visible");
    }

}
