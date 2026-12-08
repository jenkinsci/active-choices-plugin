/*
 * The MIT License (MIT)
 *
 * Copyright (c) 2014-2020 Ioannis Moutsatsos, Bruno P. Kinoshita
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

package org.biouno.unochoice;

import static org.junit.jupiter.api.Assertions.*;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;

import hudson.model.Descriptor;
import hudson.model.Items;
import org.biouno.unochoice.model.GroovyScript;
import org.jenkinsci.plugins.scriptsecurity.sandbox.groovy.SecureGroovyScript;
import org.jenkinsci.plugins.scriptsecurity.scripts.ScriptApproval;
import org.jenkinsci.plugins.scriptsecurity.scripts.languages.GroovyLanguage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.jvnet.hudson.test.JenkinsRule;
import org.jvnet.hudson.test.junit.jupiter.WithJenkins;

@WithJenkins
class TestCascadeChoiceParameter {

    private static final String SCRIPT = "return ['a', 'b']";
    private static final String FALLBACK_SCRIPT = "return ['EMPTY!']";
    private static final String REFERENCING_SCRIPT = "return [param001]";

    @BeforeEach
    void setUp(JenkinsRule j) {
        ScriptApproval.get().preapprove(SCRIPT, GroovyLanguage.get());
        ScriptApproval.get().preapprove(FALLBACK_SCRIPT, GroovyLanguage.get());
        ScriptApproval.get().preapprove(REFERENCING_SCRIPT, GroovyLanguage.get());
    }

    @Test
    void testConstructor() throws Descriptor.FormException {
        GroovyScript script = new GroovyScript(new SecureGroovyScript(SCRIPT, Boolean.FALSE, null),
                new SecureGroovyScript(FALLBACK_SCRIPT, Boolean.FALSE, null));
        CascadeChoiceParameter param = new CascadeChoiceParameter("param000", "description", "some-random-name", script,
                CascadeChoiceParameter.ELEMENT_TYPE_FORMATTED_HIDDEN_HTML, "param001, param002", true, 5);

        assertEquals("param000", param.getName());
        assertEquals("description", param.getDescription());
        assertEquals("some-random-name", param.getRandomName());
        assertEquals(script, param.getScript());
        assertEquals("ET_FORMATTED_HIDDEN_HTML", param.getChoiceType());
        assertEquals("param001, param002", param.getReferencedParameters());
        assertTrue(param.getFilterable());
        assertEquals(Integer.valueOf(5), param.getFilterLength());
    }

    @Test
    void testParameters() throws Descriptor.FormException {
        GroovyScript script = new GroovyScript(new SecureGroovyScript(SCRIPT, Boolean.FALSE, null),
                new SecureGroovyScript(FALLBACK_SCRIPT, Boolean.FALSE, null));
        CascadeChoiceParameter param = new CascadeChoiceParameter("param000", "description", "some-random-name", script,
                CascadeChoiceParameter.ELEMENT_TYPE_FORMATTED_HIDDEN_HTML, "param001, param002", true, 0);
        assertTrue(param.getParameters().isEmpty());

        Map<String, String> expected = new LinkedHashMap<>();
        expected.put("param001", "A");
        expected.put("param002", "B");
        expected.put("param003", "");
        assertEquals(expected,
                AbstractCascadableParameter.parseParameters("param001=A__LESEP__param002=B__LESEP__param003="));

        expected.clear();
        assertEquals(expected, AbstractCascadableParameter.parseParameters(""));

        assertEquals(Arrays.asList("param001", "param002"), Arrays.asList(param.getReferencedParametersAsArray()));
    }

    @Test
    void testNullFilterable() throws Descriptor.FormException {
        GroovyScript script = new GroovyScript(new SecureGroovyScript(SCRIPT, Boolean.FALSE, null),
                new SecureGroovyScript(FALLBACK_SCRIPT, Boolean.FALSE, null));
        CascadeChoiceParameter param = new CascadeChoiceParameter("param000", "description", "some-random-name", script,
                CascadeChoiceParameter.ELEMENT_TYPE_FORMATTED_HIDDEN_HTML, "param001, param002", null, 5);

        assertEquals("param000", param.getName());
        assertEquals("description", param.getDescription());
        assertEquals("some-random-name", param.getRandomName());
        assertEquals(script, param.getScript());
        assertEquals("ET_FORMATTED_HIDDEN_HTML", param.getChoiceType());
        assertEquals("param001, param002", param.getReferencedParameters());
        assertFalse(param.getFilterable());
        assertEquals(Integer.valueOf(5), param.getFilterLength());
    }

    @Test
    void testChoicesForUIUsesOnlyTheGivenValues() throws Descriptor.FormException {
        GroovyScript script = new GroovyScript(new SecureGroovyScript(REFERENCING_SCRIPT, Boolean.FALSE, null),
                new SecureGroovyScript(FALLBACK_SCRIPT, Boolean.FALSE, null));
        CascadeChoiceParameter param = new CascadeChoiceParameter("param000", "description", "some-random-name", script,
                CascadeChoiceParameter.PARAMETER_TYPE_SINGLE_SELECT, "param001", true, 0);

        assertEquals("[[B], [B]]", param.getChoicesForUI("param001=B").toString());
        assertEquals("[[C=1], [C=1]]", param.getChoicesForUI("param001=C=1").toString());
        // nothing is stored in the parameter, which every page of the job shares
        assertTrue(param.getParameters().isEmpty());
    }

    @Test
    void testConfigurationWithStoredValuesStillLoads() {
        // job configurations saved by earlier versions contain the values the UI used to store
        String xml = "<org.biouno.unochoice.CascadeChoiceParameter>"
                + "<name>param000</name><randomName>some-random-name</randomName>"
                + "<choiceType>PT_SINGLE_SELECT</choiceType><referencedParameters>param001</referencedParameters>"
                + "<parameters class=\"linked-hash-map\"><entry><string>param001</string><string>A</string></entry>"
                + "</parameters></org.biouno.unochoice.CascadeChoiceParameter>";
        CascadeChoiceParameter param = (CascadeChoiceParameter) Items.XSTREAM2.fromXML(xml);

        assertEquals("param001", param.getReferencedParameters());
        assertTrue(param.getParameters().isEmpty());
        assertFalse(Items.XSTREAM2.toXML(param).contains("<parameters"));
    }

}
