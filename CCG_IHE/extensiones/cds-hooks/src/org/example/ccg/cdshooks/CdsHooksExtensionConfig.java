package org.example.ccg.cdshooks;

import ca.uhn.fhir.context.FhirContext;
import ca.uhn.fhir.context.FhirVersionEnum;
import ca.uhn.hapi.fhir.cdshooks.module.CdsHooksObjectMapperFactory;
import org.opencds.cqf.fhir.cr.hapi.cdshooks.ICdsCrServiceRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.beans.factory.config.ConfigurableListableBeanFactory;
import org.springframework.beans.factory.support.AbstractBeanDefinition;
import org.springframework.beans.factory.support.BeanDefinitionRegistry;
import org.springframework.beans.factory.support.BeanDefinitionRegistryPostProcessor;
import org.springframework.beans.factory.support.RootBeanDefinition;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import tools.jackson.databind.json.JsonMapper;

/**
 * Extension of HAPI's CDS Hooks module for the CCG lab, loaded through the starter's
 * {@code hapi.fhir.custom-bean-packages} and {@code /app/extra-classes}.
 *
 * <ul>
 *   <li>Fixes HAPI 9.0.0 startup with CDS Hooks enabled: the bean {@code cdsHooksObjectMapperFactory} is
 *       declared as {@code tools.jackson.databind.ObjectMapper} but injected as {@code JsonMapper}, so Spring
 *       finds no candidate. The definition is replaced by one whose declared type is {@code JsonMapper}.</li>
 *   <li>Registers {@link TerminologyCdsCrService} as the R4 CDS service of Clinical Reasoning.</li>
 * </ul>
 */
@Configuration
public class CdsHooksExtensionConfig {

	private static final Logger ourLog = LoggerFactory.getLogger(CdsHooksExtensionConfig.class);
	static final String CDS_HOOKS_OBJECT_MAPPER_FACTORY = "cdsHooksObjectMapperFactory";

	@Bean
	public static BeanDefinitionRegistryPostProcessor ccgCdsHooksJsonMapperFix() {
		return new BeanDefinitionRegistryPostProcessor() {
			@Override
			public void postProcessBeanDefinitionRegistry(BeanDefinitionRegistry theRegistry) {
				if (!theRegistry.containsBeanDefinition(CDS_HOOKS_OBJECT_MAPPER_FACTORY)) {
					return;
				}
				RootBeanDefinition definition = new RootBeanDefinition(CdsHooksExtensionConfig.class);
				definition.setFactoryMethodName("cdsHooksJsonMapper");
				definition.setTargetType(JsonMapper.class);
				definition.setAutowireMode(AbstractBeanDefinition.AUTOWIRE_CONSTRUCTOR);
				theRegistry.removeBeanDefinition(CDS_HOOKS_OBJECT_MAPPER_FACTORY);
				theRegistry.registerBeanDefinition(CDS_HOOKS_OBJECT_MAPPER_FACTORY, definition);
				ourLog.info("CCG: bean {} redeclared as JsonMapper", CDS_HOOKS_OBJECT_MAPPER_FACTORY);
			}

			@Override
			public void postProcessBeanFactory(ConfigurableListableBeanFactory theBeanFactory) {
				// Nothing to do: the definition is replaced in postProcessBeanDefinitionRegistry.
			}
		};
	}

	/** Same mapper HAPI builds, exposed with the type its consumers inject. */
	public static JsonMapper cdsHooksJsonMapper(FhirContext theFhirContext) {
		return (JsonMapper) new CdsHooksObjectMapperFactory(theFhirContext).newMapper();
	}

	@Bean
	public static BeanPostProcessor ccgCdsCrServiceRegistration() {
		return new BeanPostProcessor() {
			@Override
			public Object postProcessAfterInitialization(Object theBean, String theBeanName) {
				if (theBean instanceof ICdsCrServiceRegistry registry) {
					registry.register(FhirVersionEnum.R4, TerminologyCdsCrService.class);
					ourLog.info("CCG: R4 CDS service registered as {}, terminologyEndpoint={}",
							TerminologyCdsCrService.class.getSimpleName(), TerminologyCdsCrService.terminologyEndpoint());
				}
				return theBean;
			}
		};
	}
}
