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

import hudson.model.FreeStyleProject;
import hudson.model.ParametersDefinitionProperty;
import org.biouno.unochoice.AbstractUnoChoiceParameter;
import org.biouno.unochoice.CascadeChoiceParameter;
import org.biouno.unochoice.ChoiceParameter;
import org.biouno.unochoice.model.GroovyScript;
import org.htmlunit.html.DomElement;
import org.htmlunit.html.HtmlPage;
import org.jenkinsci.plugins.scriptsecurity.sandbox.groovy.SecureGroovyScript;
import org.jenkinsci.plugins.scriptsecurity.scripts.ScriptApproval;
import org.jenkinsci.plugins.scriptsecurity.scripts.languages.GroovyLanguage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.jvnet.hudson.test.JenkinsRule;
import org.jvnet.hudson.test.junit.jupiter.WithJenkins;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@WithJenkins
class TestShowSelectedValues {

    private static final String SCRIPT = "return ['Alpha:selected', 'Beta', 'Gamma:selected']";

    private JenkinsRule j;

    @BeforeEach
    void setUp(JenkinsRule j) {
        this.j = j;
        ScriptApproval.get().preapprove(SCRIPT, GroovyLanguage.get());
    }

    private static GroovyScript script() throws Exception {
        return new GroovyScript(new SecureGroovyScript(SCRIPT, false, null), new SecureGroovyScript(SCRIPT, false, null));
    }

    private static ChoiceParameter choice(String name, String randomName, boolean showSelectedValues) throws Exception {
        ChoiceParameter parameter = new ChoiceParameter(name, "", randomName, script(),
                AbstractUnoChoiceParameter.PARAMETER_TYPE_CHECK_BOX, true, 1);
        parameter.setShowSelectedValues(showSelectedValues);
        return parameter;
    }

    private static CascadeChoiceParameter cascade(String name, String randomName, boolean showSelectedValues) throws Exception {
        CascadeChoiceParameter parameter = new CascadeChoiceParameter(name, "", randomName, script(),
                AbstractUnoChoiceParameter.PARAMETER_TYPE_CHECK_BOX, "", true, 1);
        parameter.setShowSelectedValues(showSelectedValues);
        return parameter;
    }

    @Test
    void offByDefault() throws Exception {
        assertFalse(new ChoiceParameter("a", "", "r1", script(),
                AbstractUnoChoiceParameter.PARAMETER_TYPE_CHECK_BOX, false, 1).getShowSelectedValues());
        assertFalse(new CascadeChoiceParameter("b", "", "r2", script(),
                AbstractUnoChoiceParameter.PARAMETER_TYPE_CHECK_BOX, "", false, 1).getShowSelectedValues());
    }

    @Test
    void keptWhenTheJobIsSavedFromTheConfigPage() throws Exception {
        FreeStyleProject project = j.createFreeStyleProject();
        project.addProperty(new ParametersDefinitionProperty(
                choice("on", "r1", true), cascade("cascadeOn", "r2", true), choice("off", "r3", false)));

        try (JenkinsRule.WebClient wc = j.createWebClient()) {
            // scriptler.js, from another plugin, fails under HtmlUnit; it does not change the saved form.
            wc.getOptions().setThrowExceptionOnScriptError(false);
            j.submit(wc.getPage(project, "configure").getFormByName("config"));
        }

        ParametersDefinitionProperty property = project.getProperty(ParametersDefinitionProperty.class);
        assertTrue(((ChoiceParameter) property.getParameterDefinition("on")).getShowSelectedValues());
        assertTrue(((CascadeChoiceParameter) property.getParameterDefinition("cascadeOn")).getShowSelectedValues());
        assertFalse(((ChoiceParameter) property.getParameterDefinition("off")).getShowSelectedValues());
    }

    @Test
    void offForJobsSavedBeforeTheOptionExisted() throws Exception {
        String xml = """
                <project><properties><hudson.model.ParametersDefinitionProperty><parameterDefinitions>\
                <org.biouno.unochoice.ChoiceParameter><name>old</name><randomName>r1</randomName>\
                <choiceType>PT_CHECKBOX</choiceType><filterable>true</filterable><filterLength>1</filterLength>\
                </org.biouno.unochoice.ChoiceParameter>\
                <org.biouno.unochoice.CascadeChoiceParameter><name>oldCascade</name><randomName>r2</randomName>\
                <choiceType>PT_CHECKBOX</choiceType><referencedParameters></referencedParameters>\
                </org.biouno.unochoice.CascadeChoiceParameter>\
                </parameterDefinitions></hudson.model.ParametersDefinitionProperty></properties></project>""";
        FreeStyleProject project = (FreeStyleProject) j.jenkins.createProjectFromXML("old-job",
                new ByteArrayInputStream(xml.getBytes(StandardCharsets.UTF_8)));

        ParametersDefinitionProperty property = project.getProperty(ParametersDefinitionProperty.class);
        assertFalse(((ChoiceParameter) property.getParameterDefinition("old")).getShowSelectedValues());
        assertFalse(((CascadeChoiceParameter) property.getParameterDefinition("oldCascade")).getShowSelectedValues());
    }

    @Test
    void boxShownOnlyWhenEnabled() throws Exception {
        FreeStyleProject project = j.createFreeStyleProject();
        project.addProperty(new ParametersDefinitionProperty(choice("on", "r1", true), choice("off", "r2", false)));

        try (JenkinsRule.WebClient wc = j.createWebClient()) {
            wc.setThrowExceptionOnFailingStatusCode(false);
            HtmlPage page = wc.goTo("job/" + project.getName() + "/build?delay=0sec");

            DomElement on = page.getElementById("r1");
            DomElement box = on.getFirstByXPath(
                    ".//*[contains(concat(' ', normalize-space(@class), ' '), ' ac-selected-values ')]"
            );

            assertNotNull(box, "the box should be shown when the option is on");

            DomElement count = box.getFirstByXPath(
                    ".//*[contains(concat(' ', normalize-space(@class), ' '), ' ac-selected-values__count ')]"
            );

            DomElement list = box.getFirstByXPath(
                    ".//*[contains(concat(' ', normalize-space(@class), ' '), ' ac-selected-values__list ')]"
            );

            assertEquals("2", count.getTextContent());
            assertEquals("AlphaGamma", list.getTextContent());

            // The box is display only: nothing in it is sent with the build.
            assertTrue(box.getByXPath(".//*[@name] | .//input | .//select | .//textarea").isEmpty());

            assertNull(page.getElementById("r2").getFirstByXPath(
                    ".//*[contains(concat(' ', normalize-space(@class), ' '), ' ac-selected-values ')]"
            ));
        }
    }
}
