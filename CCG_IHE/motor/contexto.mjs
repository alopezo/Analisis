export function validarContexto(parameters, catalogo) {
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
  const proposals=resources.filter(r=>r?.resourceType==='MedicationRequest' && r.status==='draft' && r.intent==='proposal');
  if(proposals.length!==1) throw Error('Se requiere exactamente una prescripcion propuesta');
  const proposal=proposals[0];
  if(proposal.encounter?.reference!==encounter) throw Error('Prescripcion de otro encuentro');
  const drug=proposal.medicationCodeableConcept?.coding?.find(c=>c.system==='https://example.org/ccg/CodeSystem/medicamentos')?.code;
  if(!catalogo.medicamentos.some(m=>m.codigo===drug)) throw Error('Medicamento fuera del catalogo');
  const dose=proposal.dosageInstruction?.[0]?.doseAndRate?.[0]?.doseQuantity;
  if(!Number.isFinite(dose?.value) || dose.value<=0 || dose.system!=='http://unitsofmeasure.org' || dose.code!=='mg') throw Error('Dosis requerida, positiva y en mg UCUM');
  const weights=resources.filter(r=>r?.resourceType==='Observation' && r.code?.coding?.some(c=>c.system==='http://loinc.org' && c.code==='29463-7'));
  if(weights.length!==1) throw Error('Se requiere exactamente un peso');
  const weight=weights[0].valueQuantity;
  if(!Number.isFinite(weight?.value) || weight.value<=0 || weight.system!=='http://unitsofmeasure.org' || weight.code!=='kg') throw Error('Peso requerido, positivo y en kg UCUM');
  const allergies=resources.filter(r=>r?.resourceType==='AllergyIntolerance');
  if(!allergies.length) throw Error('Alergias desconocidas: se requiere informacion explicita');
  for(const a of allergies) {
    if(a.patient?.reference!==subject) throw Error('Alergia de otro paciente');
    if(!a.code?.coding?.some(c=>c.system==='https://example.org/ccg/CodeSystem/categorias-alergia' && ['penicilina','aines','sulfas','ninguna'].includes(c.code))) throw Error('Categoria de alergia desconocida');
  }
  return {subject,encounter};
}
