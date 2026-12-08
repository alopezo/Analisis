// Validacion estructural del contexto de $apply.
// Principio: si no hay informacion no hay alerta. Un dato ausente (alergias, peso, dosis) no se
// rechaza: la regla correspondiente no se dispara. Se rechazan solo pedidos mal formados o
// inconsistentes, y datos presentes con unidades o valores invalidos.
export function validarContexto(parameters) {
  if(parameters?.resourceType !== 'Parameters') throw Error('Se requiere Parameters FHIR R4');
  const values = parameters.parameter || [];
  const one = name => {const p=values.filter(p=>p.name===name); if(p.length!==1) throw Error('Parametro requerido una vez: '+name); return p[0];};
  const subject=one('subject').valueString;
  const encounter=one('encounter').valueString;
  const bundle=one('data').resource;
  if(bundle?.resourceType!=='Bundle' || bundle.type!=='collection') throw Error('data debe ser Bundle collection');
  const resources=(bundle.entry || []).map(e=>e.resource);
  if(!resources.some(r=>r?.resourceType==='Patient' && 'Patient/'+r.id===subject)) throw Error('Paciente ausente');
  if(!resources.some(r=>r?.resourceType==='Encounter' && 'Encounter/'+r.id===encounter && r.subject?.reference===subject)) throw Error('Encuentro ausente o paciente diferente');
  for(const r of resources.filter(r=>['MedicationRequest','Observation'].includes(r?.resourceType))) {
    if(r.subject?.reference!==subject) throw Error('El contexto contiene datos de otro paciente');
  }
  for(const a of resources.filter(r=>r?.resourceType==='AllergyIntolerance')) {
    if(a.patient?.reference!==subject) throw Error('Alergia de otro paciente');
  }
  const proposals=resources.filter(r=>r?.resourceType==='MedicationRequest' && r.status==='draft' && r.intent==='proposal');
  if(proposals.length!==1) throw Error('Se requiere exactamente una prescripcion propuesta');
  const proposal=proposals[0];
  if(proposal.encounter?.reference!==encounter) throw Error('Prescripcion de otro encuentro');
  const dose=proposal.dosageInstruction?.[0]?.doseAndRate?.[0]?.doseQuantity;
  if(dose && (!Number.isFinite(dose.value) || dose.value<=0 || dose.system!=='http://unitsofmeasure.org' || dose.code!=='mg')) throw Error('Dosis presente: debe ser positiva y en mg UCUM');
  const weights=resources.filter(r=>r?.resourceType==='Observation' && r.code?.coding?.some(c=>c.system==='http://loinc.org' && c.code==='29463-7'));
  if(weights.length>1) throw Error('Se admite como maximo un peso');
  const weight=weights[0]?.valueQuantity;
  if(weights.length && (!Number.isFinite(weight?.value) || weight.value<=0 || weight.system!=='http://unitsofmeasure.org' || weight.code!=='kg')) throw Error('Peso presente: debe ser positivo y en kg UCUM');
  return {subject,encounter};
}
