package org.example.ccg.cdshooks;

import ca.uhn.fhir.repository.IRepository;
import ca.uhn.fhir.rest.api.server.RequestDetails;
import ca.uhn.fhir.rest.api.server.cdshooks.CdsServiceRequestJson;
import ca.uhn.fhir.rest.server.exceptions.InternalErrorException;
import ca.uhn.hapi.fhir.cdshooks.api.json.CdsServiceResponseJson;
import java.util.ArrayList;
import java.util.List;
import org.hl7.fhir.instance.model.api.IBaseParameters;
import org.hl7.fhir.r4.model.Bundle;
import org.hl7.fhir.r4.model.Coding;
import org.hl7.fhir.r4.model.DomainResource;
import org.hl7.fhir.r4.model.Endpoint;
import org.hl7.fhir.r4.model.OperationOutcome;
import org.hl7.fhir.r4.model.Parameters;
import org.hl7.fhir.r4.model.Resource;
import org.opencds.cqf.fhir.cr.hapi.cdshooks.CdsCrService;

/**
 * R4 CDS service of Clinical Reasoning with two changes:
 *
 * <ul>
 *   <li>Adds the CPG {@code terminologyEndpoint} parameter to {@code $apply}, from the environment variable
 *       {@code CCG_TERMINOLOGY_ENDPOINT}, so CQL value sets (SNOMED CT ECL included) are resolved by the
 *       terminology facade, as with the lab's {@code $apply}.</li>
 *   <li>Fails closed: if the {@code $apply} result contains OperationOutcome errors (for example a CQL
 *       condition that could not be evaluated), no cards are returned and the hook answers with an error.
 *       The stock service turns every action into a card even when its condition failed.</li>
 * </ul>
 */
public class TerminologyCdsCrService extends CdsCrService {

	static final String TERMINOLOGY_ENDPOINT_PARAMETER = "terminologyEndpoint";

	public TerminologyCdsCrService(RequestDetails theRequestDetails, IRepository theRepository) {
		super(theRequestDetails, theRepository);
	}

	static String terminologyEndpoint() {
		String value = System.getenv("CCG_TERMINOLOGY_ENDPOINT");
		return value == null || value.isBlank() ? null : value;
	}

	@Override
	public IBaseParameters encodeParams(CdsServiceRequestJson theJson) {
		IBaseParameters parameters = super.encodeParams(theJson);
		String address = terminologyEndpoint();
		if (address != null && parameters instanceof Parameters r4
				&& r4.getParameter().stream().noneMatch(p -> TERMINOLOGY_ENDPOINT_PARAMETER.equals(p.getName()))) {
			Endpoint endpoint = new Endpoint()
					.setStatus(Endpoint.EndpointStatus.ACTIVE)
					.setConnectionType(new Coding(
							"http://terminology.hl7.org/CodeSystem/endpoint-connection-type", "hl7-fhir-rest", null))
					.setAddress(address);
			endpoint.addPayloadType().setText("FHIR");
			r4.addParameter().setName(TERMINOLOGY_ENDPOINT_PARAMETER).setResource(endpoint);
		}
		return parameters;
	}

	@Override
	public CdsServiceResponseJson encodeResponse(Object theResponse) {
		if (theResponse instanceof Resource resource) {
			List<String> errors = new ArrayList<>();
			collectErrors(resource, errors);
			if (!errors.isEmpty()) {
				throw new InternalErrorException(
						"CDS evaluation failed, no cards returned: " + String.join("; ", errors));
			}
		}
		return super.encodeResponse(theResponse);
	}

	/** Walks Parameters, Bundle entries and contained resources looking for error issues. */
	static void collectErrors(Resource theResource, List<String> theErrors) {
		if (theResource == null) {
			return;
		}
		if (theResource instanceof OperationOutcome outcome) {
			for (OperationOutcome.OperationOutcomeIssueComponent issue : outcome.getIssue()) {
				if (issue.getSeverity() == OperationOutcome.IssueSeverity.ERROR
						|| issue.getSeverity() == OperationOutcome.IssueSeverity.FATAL) {
					theErrors.add(issue.getDiagnostics());
				}
			}
		}
		if (theResource instanceof Parameters parameters) {
			collectFromParameters(parameters.getParameter(), theErrors);
		}
		if (theResource instanceof Bundle bundle) {
			bundle.getEntry().forEach(entry -> collectErrors(entry.getResource(), theErrors));
		}
		if (theResource instanceof DomainResource domainResource) {
			domainResource.getContained().forEach(contained -> collectErrors(contained, theErrors));
		}
	}

	private static void collectFromParameters(
			List<Parameters.ParametersParameterComponent> theParameters, List<String> theErrors) {
		for (Parameters.ParametersParameterComponent parameter : theParameters) {
			collectErrors(parameter.getResource(), theErrors);
			collectFromParameters(parameter.getPart(), theErrors);
		}
	}
}
