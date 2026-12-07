library AlertasMedicamentos version '0.2.4'
using FHIR version '4.0.1'
context Patient

define Solicitud:
  First([MedicationRequest] M where M.status.value = 'draft' and M.intent.value = 'proposal')
define CodigosPropuestos:
  (Solicitud.medication as FHIR.CodeableConcept).coding
define Propuesto:
  First(CodigosPropuestos C where C.system.value = 'https://example.org/ccg/CodeSystem/medicamentos').code.value
define Categoria:
  case Propuesto
    when 'amoxicilina' then 'penicilina'
    when 'ampicilina' then 'penicilina'
    when 'trimetoprima-sulfametoxazol' then 'sulfas'
    when 'ibuprofeno' then 'aines'
    when 'diclofenaco' then 'aines'
    when 'paracetamol' then 'ninguna'
    when 'warfarina' then 'ninguna'
    when 'enalapril' then 'ninguna'
    when 'metformina' then 'ninguna'
    when 'omeprazol' then 'ninguna'
    when 'losartan' then 'ninguna'
    when 'ciprofloxacino' then 'ninguna'
    when 'azitromicina' then 'ninguna'
    when 'loratadina' then 'ninguna'
    else null
  end
define Alergia:
  Categoria is not null and Categoria != 'ninguna' and
  exists ([AllergyIntolerance] A where
    exists (A.clinicalStatus.coding S where S.code.value = 'active') and
    exists (A.code.coding C where C.system.value = 'https://example.org/ccg/CodeSystem/categorias-alergia' and C.code.value = Categoria))
define Peso:
  (First([Observation] O where exists (O.code.coding C where C.system.value = 'http://loinc.org' and C.code.value = '29463-7')).value as FHIR.Quantity).value.value
define Dosis:
  First(First(Solicitud.dosageInstruction).doseAndRate).dose.value.value
define Minimo:
  case Propuesto
    when 'amoxicilina' then 20
    when 'ampicilina' then 25
    when 'trimetoprima-sulfametoxazol' then 6
    when 'ibuprofeno' then 5
    when 'diclofenaco' then 1
    when 'paracetamol' then 10
    when 'warfarina' then 0.05
    when 'enalapril' then 0.1
    when 'metformina' then 10
    when 'omeprazol' then 0.5
    when 'losartan' then 0.5
    when 'ciprofloxacino' then 10
    when 'azitromicina' then 5
    when 'loratadina' then 0.1
    else null
  end
define Maximo:
  case Propuesto
    when 'amoxicilina' then 40
    when 'ampicilina' then 50
    when 'trimetoprima-sulfametoxazol' then 12
    when 'ibuprofeno' then 10
    when 'diclofenaco' then 3
    when 'paracetamol' then 15
    when 'warfarina' then 0.15
    when 'enalapril' then 0.5
    when 'metformina' then 20
    when 'omeprazol' then 1
    when 'losartan' then 1.4
    when 'ciprofloxacino' then 20
    when 'azitromicina' then 10
    when 'loratadina' then 0.3
    else null
  end
define DosisFueraDeRango:
  Peso > 0 and Dosis is not null and Minimo is not null and Maximo is not null
    and (Dosis < Peso * Minimo or Dosis > Peso * Maximo)
define Actuales:
  [MedicationRequest] M where M.status.value = 'active'
    return First(((M.medication as FHIR.CodeableConcept).coding) C where C.system.value = 'https://example.org/ccg/CodeSystem/medicamentos').code.value
define Interaccion:
  ((Propuesto = 'warfarina' and exists (Actuales M where M = 'ibuprofeno')) or (Propuesto = 'ibuprofeno' and exists (Actuales M where M = 'warfarina')))
    or ((Propuesto = 'warfarina' and exists (Actuales M where M = 'amoxicilina')) or (Propuesto = 'amoxicilina' and exists (Actuales M where M = 'warfarina')))
    or ((Propuesto = 'enalapril' and exists (Actuales M where M = 'ibuprofeno')) or (Propuesto = 'ibuprofeno' and exists (Actuales M where M = 'enalapril')))
    or ((Propuesto = 'metformina' and exists (Actuales M where M = 'ciprofloxacino')) or (Propuesto = 'ciprofloxacino' and exists (Actuales M where M = 'metformina')))
    or ((Propuesto = 'losartan' and exists (Actuales M where M = 'ibuprofeno')) or (Propuesto = 'ibuprofeno' and exists (Actuales M where M = 'losartan')))
    or ((Propuesto = 'omeprazol' and exists (Actuales M where M = 'warfarina')) or (Propuesto = 'warfarina' and exists (Actuales M where M = 'omeprazol')))
    or ((Propuesto = 'azitromicina' and exists (Actuales M where M = 'warfarina')) or (Propuesto = 'warfarina' and exists (Actuales M where M = 'azitromicina')))
    or ((Propuesto = 'ciprofloxacino' and exists (Actuales M where M = 'warfarina')) or (Propuesto = 'warfarina' and exists (Actuales M where M = 'ciprofloxacino')))
