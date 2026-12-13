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
package org.biouno.unochoice.model;

import hudson.model.Descriptor;
import org.jenkinsci.plugins.scriptsecurity.sandbox.groovy.SecureGroovyScript;
import org.jenkinsci.plugins.scriptsecurity.scripts.ScriptApproval;
import org.jenkinsci.plugins.scriptsecurity.scripts.languages.GroovyLanguage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.jvnet.hudson.test.JenkinsRule;
import org.jvnet.hudson.test.junit.jupiter.WithJenkins;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;


@WithJenkins
public class TestGroovyScriptLinkageError {

    private static final String MAIN_SCRIPT="throw new NoClassDefFoundError('Simulated missing class')";

    private static final String FALLBACK_SCRIPT="return 'fallback'";

    @BeforeEach
    void setUp(JenkinsRule j){
        ScriptApproval.get().preapprove(MAIN_SCRIPT, GroovyLanguage.get());
        ScriptApproval.get().preapprove(FALLBACK_SCRIPT, GroovyLanguage.get());

    }

    @Test
    void testFallbackWhenMainScriptThrowsLinkageError() throws Descriptor.FormException{
        GroovyScript script=new GroovyScript(
                new SecureGroovyScript(MAIN_SCRIPT,Boolean.FALSE,null),
                new SecureGroovyScript(FALLBACK_SCRIPT,Boolean.FALSE,null)
        );

        assertEquals("fallback",script.eval());
    }

    @Test
    void testFallbackScriptThrowsLinkageError() throws Descriptor.FormException{

        String mainScript="throw new RuntimeException('Main script failed')";
        String fallbackScript="throw new NoClassDefFoundError('Fallback class missing')";

        ScriptApproval.get().preapprove(mainScript, GroovyLanguage.get());
        ScriptApproval.get().preapprove(fallbackScript, GroovyLanguage.get());

        GroovyScript script=new GroovyScript(
                new SecureGroovyScript(mainScript,Boolean.FALSE,null),
                new SecureGroovyScript(fallbackScript,Boolean.FALSE,null)
        );
        RuntimeException exception=assertThrows(
                RuntimeException.class,
                script::eval);
        assertEquals(
                NoClassDefFoundError.class,
                exception.getCause().getClass()
        );


    }

    @Test
    void testMainScriptThrowsLinkageErrorWithoutFallback()
                    throws Descriptor.FormException{

        String mainScript="throw new NoClassDefFoundError('Main class missing')";
        ScriptApproval.get().preapprove(mainScript, GroovyLanguage.get());
        GroovyScript script=new GroovyScript(
                new SecureGroovyScript(mainScript,false,null),
                null
        );
        RuntimeException exception=assertThrows(RuntimeException.class,
                script::eval);
        assertEquals(NoClassDefFoundError.class,
                exception.getCause().getClass());

    }
}
