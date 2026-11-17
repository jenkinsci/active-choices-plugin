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

package org.biouno.unochoice;

import edu.umd.cs.findbugs.annotations.NonNull;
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

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

@WithJenkins
class TestCascadeChoiceParameter {

    private static final String SCRIPT = "return ['a', 'b']";
    private static final String FALLBACK_SCRIPT = "return ['EMPTY!']";
    private static final String REFERENCING_SCRIPT = "return [param001]";

    /**
     * Approves the Groovy scripts used by the tests before each test runs.
     */
    @BeforeEach
    void setUp(JenkinsRule ignoredJenkinsRule) {
        ScriptApproval.get().preapprove(SCRIPT, GroovyLanguage.get());
        ScriptApproval.get().preapprove(FALLBACK_SCRIPT, GroovyLanguage.get());
        ScriptApproval.get().preapprove(REFERENCING_SCRIPT, GroovyLanguage.get());
    }

    /**
     * Verifies that the CascadeChoiceParameter constructor correctly initialises
     * the parameter name, description, script, choice type, referenced parameters,
     * and filtering configuration.
     */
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

    /**
     * Verifies that parameter strings are correctly parsed, and that referenced
     * parameter names are returned as an array.
     */
    @Test
    void testParameters() throws Descriptor.FormException {
        GroovyScript script = new GroovyScript(new SecureGroovyScript(SCRIPT, Boolean.FALSE, null),
                new SecureGroovyScript(FALLBACK_SCRIPT, Boolean.FALSE, null));
        CascadeChoiceParameter param = new CascadeChoiceParameter("param000", "description", "some-random-name", script,
                CascadeChoiceParameter.ELEMENT_TYPE_FORMATTED_HIDDEN_HTML, "param001, param002", true, 0);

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

    /**
     * Verifies that a null filterable configuration defaults to false.
     */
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

    /**
     * Verifies that getChoicesForUI evaluates the script using only the parameter
     * values supplied by the current request, without storing them in the shared
     * parameter instance.
     */
    @Test
    void testChoicesForUIUsesOnlyTheGivenValues() throws Descriptor.FormException {
        GroovyScript script = new GroovyScript(new SecureGroovyScript(REFERENCING_SCRIPT, Boolean.FALSE, null),
                new SecureGroovyScript(FALLBACK_SCRIPT, Boolean.FALSE, null));
        CascadeChoiceParameter param = new CascadeChoiceParameter("param000", "description", "some-random-name", script,
                CascadeChoiceParameter.PARAMETER_TYPE_SINGLE_SELECT, "param001", true, 0);

        assertEquals("[[B], [B]]", param.getChoicesForUI("param001=B").toString());
        assertEquals("[[C=1], [C=1]]", param.getChoicesForUI("param001=C=1").toString());
        // nothing is stored in the parameter, which every page of the job shares
        assertEquals("{EMPTY!=EMPTY!}", param.getChoices().toString());
    }

    /**
     * Verifies backward compatibility with job configurations containing
     * previously persisted parameter values. Old configurations should still
     * load correctly, but the obsolete parameter values should not be retained.
     */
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
        assertFalse(Items.XSTREAM2.toXML(param).contains("<parameters"));
    }

    /**
     * Verifies that concurrent users receive choices based on their own
     * parameter values.
     *
     * <p>Two users (Alice and Bob) evaluate the same CascadeChoiceParameter
     * simultaneously, supplying different values for the referenced parameter.</p>
     *
     * <p>A CountDownLatch synchronises the start of both requests, allowing
     * them to proceed at approximately the same time and increasing the
     * likelihood of overlapping script evaluations.</p>
     *
     * <p>Each request should receive its own choices:</p>
     *
     * <ul>
     *     <li>Alice receives [[A], [A]].</li>
     *     <li>Bob receives [[B], [B]].</li>
     * </ul>
     *
     * <p>The test also verifies that request-specific parameter values are not
     * stored in the shared parameter instance.</p>
     *
     * <p>This protects against race conditions where one user's parameter values
     * could overwrite another user's values during concurrent requests.</p>
     *
     * <p>This test is not perfect, as it may fail to reproduce the two users
     * executing simultaneously. But this is still a good test to detect any
     * possible regressions in the future.</p>
     */
    @Test
    void testConcurrentUsersGetTheirOwnChoices() throws Exception {
        String scriptContent = "return [param001]";

        ScriptApproval.get().preapprove(scriptContent, GroovyLanguage.get());

        CascadeChoiceParameter param = getParam(scriptContent);

        ExecutorService executor = Executors.newFixedThreadPool(2);

        try {
            CountDownLatch start = new CountDownLatch(1);

            Future<List<Object>> alice = executor.submit(() -> {
                start.await();
                return param.getChoicesForUI("param001=A");
            });

            Future<List<Object>> bob = executor.submit(() -> {
                start.await();
                return param.getChoicesForUI("param001=B");
            });

            start.countDown();

            assertEquals("[[A], [A]]", alice.get(10, TimeUnit.SECONDS).toString());
            assertEquals("[[B], [B]]", bob.get(10, TimeUnit.SECONDS).toString());

            assertEquals("{EMPTY!=EMPTY!}", param.getChoices().toString());

        } finally {
            executor.shutdownNow();
            assertTrue(executor.awaitTermination(10, TimeUnit.SECONDS));
        }
    }

    private static @NonNull CascadeChoiceParameter getParam(String scriptContent) throws Descriptor.FormException {
        GroovyScript script = new GroovyScript(
                new SecureGroovyScript(scriptContent, Boolean.FALSE, null),
                new SecureGroovyScript(FALLBACK_SCRIPT, Boolean.FALSE, null));

        return new CascadeChoiceParameter(
                "param000",
                "description",
                "some-random-name",
                script,
                CascadeChoiceParameter.PARAMETER_TYPE_SINGLE_SELECT,
                "param001",
                true,
                0);
    }

}
