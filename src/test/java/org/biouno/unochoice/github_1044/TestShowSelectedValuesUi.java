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
package org.biouno.unochoice.github_1044;

import hudson.model.FreeStyleBuild;
import hudson.model.FreeStyleProject;
import hudson.model.ParametersAction;
import hudson.model.ParametersDefinitionProperty;
import org.biouno.unochoice.AbstractUnoChoiceParameter;
import org.biouno.unochoice.BaseUiTest;
import org.biouno.unochoice.ChoiceParameter;
import org.biouno.unochoice.model.GroovyScript;
import org.jenkinsci.plugins.scriptsecurity.sandbox.groovy.SecureGroovyScript;
import org.jenkinsci.plugins.scriptsecurity.scripts.ScriptApproval;
import org.jenkinsci.plugins.scriptsecurity.scripts.languages.GroovyLanguage;
import org.junit.jupiter.api.Test;
import org.openqa.selenium.By;
import org.openqa.selenium.JavascriptExecutor;
import org.openqa.selenium.WebElement;

import java.util.List;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * Checks in a browser that the box lists the checked values while boxes are clicked and filtered.
 */
class TestShowSelectedValuesUi extends BaseUiTest {

    private static final String SCRIPT = "return (1..60).collect { String.format('item-%02d', it) }";

    private FreeStyleProject createJob() throws Exception {
        ScriptApproval.get().preapprove(SCRIPT, GroovyLanguage.get());
        GroovyScript script = new GroovyScript(new SecureGroovyScript(SCRIPT, false, null),
                new SecureGroovyScript(SCRIPT, false, null));
        ChoiceParameter items = new ChoiceParameter("items", "", "items-random", script,
                AbstractUnoChoiceParameter.PARAMETER_TYPE_CHECK_BOX, true, 1);
        items.setShowSelectedValues(true);
        FreeStyleProject project = j.createFreeStyleProject("selected-values");
        project.addProperty(new ParametersDefinitionProperty(items));
        return project;
    }

    private List<String> shown() {
        return driver.findElements(By.cssSelector(".ac-selected-values__list li")).stream()
                .map(WebElement::getText)
                .collect(Collectors.toList());
    }

    private void click(String value) {
        WebElement input = retryOnStale(() -> driver.findElement(By.cssSelector("input[type='checkbox'][value='" + value + "']")));
        ((JavascriptExecutor) driver).executeScript("arguments[0].scrollIntoView({block: 'center'})", input);
        getLabel(input).click();
    }

    @Test
    void boxFollowsClicksAndFilter() throws Exception {
        FreeStyleProject project = createJob();
        driver.get(j.getURL() + "job/" + project.getName() + "/build?delay=0sec");
        waitLoadingMessage();
        waitForCheckboxes("items", 60);

        assertEquals(List.of("None selected"), shown());

        click("item-03");
        click("item-42");
        wait.until(d -> shown().equals(List.of("item-03", "item-42")));
        assertEquals("2", driver.findElement(By.cssSelector(".ac-selected-values__count")).getText());

        WebElement filter = driver.findElement(By.cssSelector("div.active-choice[name='parameter'] > input.uno_choice_filter"));
        filter.sendKeys("item-4");
        waitForCheckboxes("items", 10);
        // The filter takes the other boxes off the page, so only what is still on the page is listed.
        wait.until(d -> shown().equals(List.of("item-42")));

        click("item-47");
        wait.until(d -> shown().equals(List.of("item-42", "item-47")));

        filter.clear();
        filter.sendKeys(" ");
        filter.sendKeys("\b");
        waitForCheckboxes("items", 60);
        wait.until(d -> shown().equals(List.of("item-03", "item-42", "item-47")));

        driver.findElement(By.cssSelector("form[name='parameters'] button.jenkins-button--primary")).click();
        FreeStyleBuild build = wait.until(d -> project.getBuildByNumber(1));
        j.waitForCompletion(build);
        String value = (String) build.getAction(ParametersAction.class).getParameter("items").getValue();
        assertEquals("item-03,item-42,item-47", value);
    }
}
