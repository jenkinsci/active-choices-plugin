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

import hudson.model.ParametersDefinitionProperty;
import org.biouno.unochoice.model.GroovyScript;
import org.jenkinsci.plugins.scriptsecurity.sandbox.groovy.SecureGroovyScript;
import org.jenkinsci.plugins.scriptsecurity.scripts.ScriptApproval;
import org.jenkinsci.plugins.scriptsecurity.scripts.languages.GroovyLanguage;
import org.jenkinsci.plugins.workflow.cps.CpsFlowDefinition;
import org.jenkinsci.plugins.workflow.job.WorkflowJob;
import org.jenkinsci.plugins.workflow.job.WorkflowRun;
import org.junit.jupiter.api.Test;
import org.jvnet.hudson.test.Issue;
import org.jvnet.hudson.test.JenkinsRule;
import org.jvnet.hudson.test.junit.jupiter.WithJenkins;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

/**
 * Tests for the variables created by the plugin (e.g., `jenkinsProject` and `jenkinsBuild`).
 *
 * @since 2.8.12
 */
@WithJenkins
class TestPipelineScriptBindings {

    @Issue("1091")
    @Test
    void exposesProjectAndLastBuildToApprovedScript(JenkinsRule j) throws Exception {
        String script = """
                String jobName = jenkinsProject.getName()
                int buildNumber = jenkinsBuild.getNumber()
                return [jobName, buildNumber]""";
        String fallback = "return ['fallback']";
        ScriptApproval.get().preapprove(script, GroovyLanguage.get());
        ScriptApproval.get().preapprove(fallback, GroovyLanguage.get());

        WorkflowJob job = j.createProject(WorkflowJob.class, "pipeline-bindings");
        job.setDefinition(new CpsFlowDefinition("echo 'hello'", true));
        WorkflowRun build = j.assertBuildStatusSuccess(job.scheduleBuild2(0));
        assertFalse(build.getHasArtifacts());

        ChoiceParameter parameter = new ChoiceParameter("choice", "description", "pipeline-bindings-parameter",
                new GroovyScript(new SecureGroovyScript(script, false, null),
                        new SecureGroovyScript(fallback, false, null)),
                AbstractUnoChoiceParameter.PARAMETER_TYPE_SINGLE_SELECT, false, 1);
        job.addProperty(new ParametersDefinitionProperty(parameter));

        List<Object> expected = List.of(job.getName(), build.getNumber());
        assertEquals(expected, List.copyOf(parameter.getChoices().keySet()));
        assertEquals(expected, List.copyOf(parameter.getChoices().keySet()));
    }
}
