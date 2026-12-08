library AlertasMedicamentos version '0.3.0'
using FHIR version '4.0.1'
context Patient

// Los conjuntos de productos se definen con ECL sobre toda la jerarquia de SNOMED CT y se
// resuelven en tiempo de ejecucion con el terminologyEndpoint de $apply (ValueSets implicitos).
define function Contiene(codigos List<System.Code>, ecl String):
  exists (codigos C where C in System.ValueSet { id: 'http://snomed.info/sct?fhir_vs=ecl/' + ecl })
define function Snomed(concepto FHIR.CodeableConcept):
  (concepto.coding) C where C.system.value = 'http://snomed.info/sct'
    return System.Code { code: C.code.value, system: C.system.value }

define Solicitud:
  First([MedicationRequest] M where M.status.value = 'draft' and M.intent.value = 'proposal')
define Propuestos:
  Snomed(Solicitud.medication as FHIR.CodeableConcept)

// Alergia: el nivel de agregacion lo da el alergeno registrado (sustancia, producto o hallazgo).
// Sustancias: el alergeno si es sustancia, su agente causal si es hallazgo, o los principios
// activos si es producto. Los productos de uso local no generan alerta.
define function Sustancias(alergeno String):
  '( ( ' + alergeno + ' AND < 105590001 ) OR ( ( ' + alergeno + ' . 246075003 ) AND < 105590001 ) OR ( '
    + alergeno + ' . << 127489000 ) OR ( ( ' + alergeno + ' . 246075003 ) . << 127489000 ) )'
define function ProductosConAlergeno(alergeno String):
  '< 763158003 : [0..0] 411116001 = ( << 740596000 OR << 385276004 OR << 385277008 OR << 385290001 OR << 385292009 OR << 385273007 ), << 127489000 = ( << ' + Sustancias(alergeno)
    + ' OR ( < 105590001 : 738774007 = << ' + Sustancias(alergeno) + ' ) )'
define Alergenos:
  [AllergyIntolerance] A
    where exists (A.clinicalStatus.coding S where S.code.value = 'active')
      and not exists (A.verificationStatus.coding V where V.code.value = 'refuted')
    return First(A.code.coding C where C.system.value = 'http://snomed.info/sct').code.value
define Alergia:
  exists (Alergenos X where X is not null and Contiene(Propuestos, ProductosConAlergeno(X)))

// Dosis: rangos del Excel (conocimiento terapeutico, no esta en SNOMED CT) por medicamento.
define Peso:
  (First([Observation] O where exists (O.code.coding C where C.system.value = 'http://loinc.org' and C.code.value = '29463-7')).value as FHIR.Quantity).value.value
define Dosis:
  First(First(Solicitud.dosageInstruction).doseAndRate).dose.value.value
define Rangos:
  {
    Tuple { medicamento: 'amoxicilina', ecl: '( < 763158003 : << 127489000 = ( << 372687004 OR ( < 105590001 : 738774007 = << 372687004 ) ) )', minimo: 20.0, maximo: 40.0 },
    Tuple { medicamento: 'ampicilina', ecl: '( < 763158003 : << 127489000 = ( << 387170002 OR ( < 105590001 : 738774007 = << 387170002 ) ) )', minimo: 25.0, maximo: 50.0 },
    Tuple { medicamento: 'trimetoprima-sulfametoxazol', ecl: '( < 763158003 : << 127489000 = ( << 363528007 OR ( < 105590001 : 738774007 = << 363528007 ) ) ) AND ( < 763158003 : << 127489000 = ( << 387179001 OR ( < 105590001 : 738774007 = << 387179001 ) ) )', minimo: 6.0, maximo: 12.0 },
    Tuple { medicamento: 'ibuprofeno', ecl: '( < 763158003 : << 127489000 = ( << 387207008 OR ( < 105590001 : 738774007 = << 387207008 ) ) )', minimo: 5.0, maximo: 10.0 },
    Tuple { medicamento: 'diclofenaco', ecl: '( < 763158003 : << 127489000 = ( << 7034005 OR ( < 105590001 : 738774007 = << 7034005 ) ) )', minimo: 1.0, maximo: 3.0 },
    Tuple { medicamento: 'paracetamol', ecl: '( < 763158003 : << 127489000 = ( << 387517004 OR ( < 105590001 : 738774007 = << 387517004 ) ) )', minimo: 10.0, maximo: 15.0 },
    Tuple { medicamento: 'warfarina', ecl: '( < 763158003 : << 127489000 = ( << 372756006 OR ( < 105590001 : 738774007 = << 372756006 ) ) )', minimo: 0.05, maximo: 0.15 },
    Tuple { medicamento: 'enalapril', ecl: '( < 763158003 : << 127489000 = ( << 372658000 OR ( < 105590001 : 738774007 = << 372658000 ) ) )', minimo: 0.1, maximo: 0.5 },
    Tuple { medicamento: 'metformina', ecl: '( < 763158003 : << 127489000 = ( << 372567009 OR ( < 105590001 : 738774007 = << 372567009 ) ) )', minimo: 10.0, maximo: 20.0 },
    Tuple { medicamento: 'omeprazol', ecl: '( < 763158003 : << 127489000 = ( << 387137007 OR ( < 105590001 : 738774007 = << 387137007 ) ) )', minimo: 0.5, maximo: 1.0 },
    Tuple { medicamento: 'losartan', ecl: '( < 763158003 : << 127489000 = ( << 373567002 OR ( < 105590001 : 738774007 = << 373567002 ) ) )', minimo: 0.5, maximo: 1.4 },
    Tuple { medicamento: 'ciprofloxacino', ecl: '( < 763158003 : << 127489000 = ( << 372840008 OR ( < 105590001 : 738774007 = << 372840008 ) ) )', minimo: 10.0, maximo: 20.0 },
    Tuple { medicamento: 'azitromicina', ecl: '( < 763158003 : << 127489000 = ( << 387531004 OR ( < 105590001 : 738774007 = << 387531004 ) ) )', minimo: 5.0, maximo: 10.0 },
    Tuple { medicamento: 'loratadina', ecl: '( < 763158003 : << 127489000 = ( << 386884002 OR ( < 105590001 : 738774007 = << 386884002 ) ) )', minimo: 0.1, maximo: 0.3 }
  }
define Rango:
  First(Rangos R where Contiene(Propuestos, R.ecl))
define Minimo:
  Rango.minimo
define Maximo:
  Rango.maximo
define DosisFueraDeRango:
  Peso > 0 and Dosis is not null and Minimo is not null and Maximo is not null
    and (Dosis < Peso * Minimo or Dosis > Peso * Maximo)

// Interacciones: pares del Excel, cada extremo como conjunto de productos que contienen la sustancia.
define Actuales:
  flatten ([MedicationRequest] M where M.status.value = 'active' return Snomed(M.medication as FHIR.CodeableConcept))
define Interaccion:
  // warfarina + ibuprofeno
    (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 372756006 OR ( < 105590001 : 738774007 = << 372756006 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 387207008 OR ( < 105590001 : 738774007 = << 387207008 ) ) )'))
    or (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 387207008 OR ( < 105590001 : 738774007 = << 387207008 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 372756006 OR ( < 105590001 : 738774007 = << 372756006 ) ) )'))
    or // warfarina + amoxicilina
    (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 372756006 OR ( < 105590001 : 738774007 = << 372756006 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 372687004 OR ( < 105590001 : 738774007 = << 372687004 ) ) )'))
    or (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 372687004 OR ( < 105590001 : 738774007 = << 372687004 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 372756006 OR ( < 105590001 : 738774007 = << 372756006 ) ) )'))
    or // enalapril + ibuprofeno
    (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 372658000 OR ( < 105590001 : 738774007 = << 372658000 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 387207008 OR ( < 105590001 : 738774007 = << 387207008 ) ) )'))
    or (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 387207008 OR ( < 105590001 : 738774007 = << 387207008 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 372658000 OR ( < 105590001 : 738774007 = << 372658000 ) ) )'))
    or // metformina + ciprofloxacino
    (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 372567009 OR ( < 105590001 : 738774007 = << 372567009 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 372840008 OR ( < 105590001 : 738774007 = << 372840008 ) ) )'))
    or (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 372840008 OR ( < 105590001 : 738774007 = << 372840008 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 372567009 OR ( < 105590001 : 738774007 = << 372567009 ) ) )'))
    or // losartan + ibuprofeno
    (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 373567002 OR ( < 105590001 : 738774007 = << 373567002 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 387207008 OR ( < 105590001 : 738774007 = << 387207008 ) ) )'))
    or (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 387207008 OR ( < 105590001 : 738774007 = << 387207008 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 373567002 OR ( < 105590001 : 738774007 = << 373567002 ) ) )'))
    or // omeprazol + warfarina
    (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 387137007 OR ( < 105590001 : 738774007 = << 387137007 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 372756006 OR ( < 105590001 : 738774007 = << 372756006 ) ) )'))
    or (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 372756006 OR ( < 105590001 : 738774007 = << 372756006 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 387137007 OR ( < 105590001 : 738774007 = << 387137007 ) ) )'))
    or // azitromicina + warfarina
    (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 387531004 OR ( < 105590001 : 738774007 = << 387531004 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 372756006 OR ( < 105590001 : 738774007 = << 372756006 ) ) )'))
    or (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 372756006 OR ( < 105590001 : 738774007 = << 372756006 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 387531004 OR ( < 105590001 : 738774007 = << 387531004 ) ) )'))
    or // ciprofloxacino + warfarina
    (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 372840008 OR ( < 105590001 : 738774007 = << 372840008 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 372756006 OR ( < 105590001 : 738774007 = << 372756006 ) ) )'))
    or (Contiene(Propuestos, '( < 763158003 : << 127489000 = ( << 372756006 OR ( < 105590001 : 738774007 = << 372756006 ) ) )') and Contiene(Actuales, '( < 763158003 : << 127489000 = ( << 372840008 OR ( < 105590001 : 738774007 = << 372840008 ) ) )'))
