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
import org.hl7.fhir.r4.model.BooleanType;
import org.hl7.fhir.r4.model.Endpoint;
import org.hl7.fhir.r4.model.Extension;
import org.hl7.fhir.r4.model.OperationOutcome;
import org.hl7.fhir.r4.model.Parameters;
import org.hl7.fhir.r4.model.RequestGroup;
import org.hl7.fhir.r4.model.Resource;
import org.opencds.cqf.fhir.cr.hapi.cdshooks.CdsCrService;

/**
 * R4 CDS service of Clinical Reasoning with these changes:
 *
 * <ul>
 *   <li>Adds the resources of {@code context.draftOrders} (order-select, order-sign) to the {@code data}
 *       parameter, so CQL can retrieve the proposed orders like any other clinical data. The stock service
 *       only passes them as a CQL parameter named {@code draftOrders}.</li>
 *   <li>Adds the CPG {@code terminologyEndpoint} parameter to {@code $apply}, from the environment variable
 *       {@code CCG_TERMINOLOGY_ENDPOINT}, so CQL value sets (SNOMED CT ECL included) are resolved by the
 *       terminology facade, as with the lab's {@code $apply}.</li>
 *   <li>Fails closed: if the {@code $apply} result contains OperationOutcome errors (for example a CQL
 *       condition that could not be evaluated), no cards are returned and the hook answers with an error.
 *       The stock service turns every action into a card even when its condition failed.</li>
 *   <li>Only applicable actions become cards: an action whose condition result (CPG extension
 *       {@code cpg-action-condition-result}) is not {@code true}, for example {@code null} because data is
 *       missing, is removed before encoding. The stock encoder turns it into a card.</li>
 * </ul>
 */
public class TerminologyCdsCrService extends CdsCrService {

	static final String TERMINOLOGY_ENDPOINT_PARAMETER = "terminologyEndpoint";
	static final String DATA_PARAMETER = "data";
	static final String DRAFT_ORDERS = "draftOrders";
	static final String CONDITION_RESULT =
			"http://hl7.org/fhir/uv/cpg/StructureDefinition/cpg-action-condition-result";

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
		if (parameters instanceof Parameters r4 && theJson.getContext() != null
				&& theJson.getContext().containsKey(DRAFT_ORDERS)
				&& theJson.getContext().getResource(DRAFT_ORDERS) instanceof Bundle draftOrders) {
			addToData(r4, draftOrders);
		}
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

	/** Appends the draft orders to the data Bundle, creating it when the request had no prefetch. */
	static void addToData(Parameters theParameters, Bundle theDraftOrders) {
		Bundle data = theParameters.getParameter().stream()
				.filter(p -> DATA_PARAMETER.equals(p.getName()) && p.getResource() instanceof Bundle)
				.map(p -> (Bundle) p.getResource())
				.findFirst()
				.orElseGet(() -> {
					Bundle created = new Bundle().setType(Bundle.BundleType.COLLECTION);
					theParameters.addParameter().setName(DATA_PARAMETER).setResource(created);
					return created;
				});
		theDraftOrders.getEntry().stream()
				.filter(Bundle.BundleEntryComponent::hasResource)
				.forEach(entry -> data.addEntry().setResource(entry.getResource()));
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
			removeNotApplicableActions(resource);
		}
		return super.encodeResponse(theResponse);
	}

	/** Removes, in every RequestGroup of the result, the actions whose condition did not evaluate to true. */
	static void removeNotApplicableActions(Resource theResource) {
		if (theResource == null) {
			return;
		}
		if (theResource instanceof RequestGroup group) {
			pruneActions(group.getAction());
		}
		if (theResource instanceof Parameters parameters) {
			parameters.getParameter().forEach(p -> removeNotApplicableActions(p.getResource()));
		}
		if (theResource instanceof Bundle bundle) {
			bundle.getEntry().forEach(entry -> removeNotApplicableActions(entry.getResource()));
		}
		if (theResource instanceof DomainResource domainResource) {
			domainResource.getContained().forEach(contained -> removeNotApplicableActions(contained));
		}
	}

	private static void pruneActions(List<RequestGroup.RequestGroupActionComponent> theActions) {
		theActions.removeIf(action -> !isApplicable(action));
		theActions.forEach(action -> pruneActions(action.getAction()));
	}

	/** An action is applicable unless one of its conditions records a result other than true. */
	static boolean isApplicable(RequestGroup.RequestGroupActionComponent theAction) {
		for (RequestGroup.RequestGroupActionConditionComponent condition : theAction.getCondition()) {
			Extension result = condition.getExtensionByUrl(CONDITION_RESULT);
			if (result != null && !(result.getValue() instanceof BooleanType value && value.booleanValue())) {
				return false;
			}
		}
		return true;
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
