"""Genera artefactos reproducibles desde el Excel didactico, sin modificarlo."""
import base64
import hashlib
import html
import json
import unicodedata
from pathlib import Path
import openpyxl

ROOT = Path(__file__).resolve().parents[1]
GUIDE = ROOT / 'guias/alertas-medicamentos'
FHIR = GUIDE / 'fhir'
BASE = 'https://example.org/ccg'
CCG = 'https://profiles.ihe.net/QRPH/CCG/StructureDefinition/'
VERSION = '0.3.1'
SCT = 'http://snomed.info/sct'
ECL = SCT + '?fhir_vs=ecl/'

def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

def code(text):
    return ''.join(c for c in unicodedata.normalize('NFD', text.lower()) if unicodedata.category(c) != 'Mn').replace(' ', '-')

def concept(system, value):
    return {'coding': [{'system': system, 'code': value}]}

def artifact(kind, id, name, title, profile=None):
    result = dict(resourceType=kind, id=id, url=f'{BASE}/{kind}/{id}', version=VERSION,
                  name=name, title=title, status='draft', experimental=True,
                  date='2026-12-10', publisher='CCG IHE - prototipo didactico')
    if profile:
        result['meta'] = {'profile': [CCG + profile]}
    result['text'] = {'status': 'generated', 'div': '<div xmlns="http://www.w3.org/1999/xhtml"><p>' + html.escape(title) + '</p><p>Version ' + VERSION + '. Borrador didactico; datos ficticios.</p></div>'}
    return result

def productos(sustancias):
    # Productos que contienen todas las sustancias: principio activo (incluye el preciso de
    # los clinical drugs) por subsuncion, y sus sales (Is modification of).
    return ' AND '.join(f'( < 763158003 : << 127489000 = ( << {s} OR ( < 105590001 : 738774007 = << {s} ) ) )' for s in sustancias)

def snomed_cql(meds, interactions, sct):
    formas = ' OR '.join(f'<< {c}' for c, _ in sct['formasUsoLocal'])
    sustancias = lambda m: [c for c, _ in sct['medicamentos'][m]['sustancias']]
    rangos = ',\n'.join(f"    Tuple {{ medicamento: '{m['codigo']}', ecl: '{productos(sustancias(m['codigo']))}', minimo: {float(m['dosisMinMgKg'])}, maximo: {float(m['dosisMaxMgKg'])} }}" for m in meds)
    ecl = {m['codigo']: productos(sustancias(m['codigo'])) for m in meds}
    pairs = '\n    or '.join(f"// {i['a']} + {i['b']}\n    (Contiene(Propuestos, '{ecl[i['a']]}') and Contiene(Actuales, '{ecl[i['b']]}'))\n    or (Contiene(Propuestos, '{ecl[i['b']]}') and Contiene(Actuales, '{ecl[i['a']]}'))" for i in interactions)
    return f'''library AlertasMedicamentos version '{VERSION}'
using FHIR version '4.0.1'
context Patient

// Los conjuntos de productos se definen con ECL sobre toda la jerarquia de SNOMED CT y se
// resuelven en tiempo de ejecucion con el terminologyEndpoint de $apply (ValueSets implicitos).
define function Contiene(codigos List<System.Code>, ecl String):
  exists (codigos C where C in System.ValueSet {{ id: '{ECL}' + ecl }})
define function Snomed(concepto FHIR.CodeableConcept):
  (concepto.coding) C where C.system.value = '{SCT}'
    return System.Code {{ code: C.code.value, system: C.system.value }}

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
  '< 763158003 : [0..0] 411116001 = ( {formas} ), << 127489000 = ( << ' + Sustancias(alergeno)
    + ' OR ( < 105590001 : 738774007 = << ' + Sustancias(alergeno) + ' ) )'
define Alergenos:
  [AllergyIntolerance] A
    where exists (A.clinicalStatus.coding S where S.code.value = 'active')
      and not exists (A.verificationStatus.coding V where V.code.value = 'refuted')
    return First(A.code.coding C where C.system.value = '{SCT}').code.value
define Alergia:
  exists (Alergenos X where X is not null and Contiene(Propuestos, ProductosConAlergeno(X)))

// Dosis: rangos del Excel (conocimiento terapeutico, no esta en SNOMED CT) por medicamento.
define Peso:
  (First([Observation] O where exists (O.code.coding C where C.system.value = 'http://loinc.org' and C.code.value = '29463-7')).value as FHIR.Quantity).value.value
define Dosis:
  First(First(Solicitud.dosageInstruction).doseAndRate).dose.value.value
define Rangos:
  {{
{rangos}
  }}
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
  {pairs}
'''

def build():
    sct = json.loads((GUIDE / 'snomed.json').read_text(encoding='utf-8'))
    w = openpyxl.load_workbook(ROOT / 'datos/cdss_farmacia_excel.xlsx', read_only=True, data_only=True)
    meds = [dict(codigo=code(r[0]), nombre=r[0], categoriaAlergia=code(r[1]),
                 dosisMinMgKg=r[2], dosisMaxMgKg=r[3], origen=f'Medicamentos_Referencia!A{i}:D{i}')
            for i, r in enumerate(list(w.worksheets[0].values)[1:], 2) if r[0]]
    interactions = [dict(a=code(r[0]), b=code(r[1]), riesgo=r[2], descripcion=r[3], origen=f'Interacciones!A{i}:E{i}')
                    for i, r in enumerate(list(w.worksheets[1].values)[1:], 2) if r[0]]
    catalog = json.loads((GUIDE / 'catalogo.json').read_text(encoding='utf-8'))
    catalog.update(version=VERSION, medicamentos=meds, interacciones=interactions,
                   fuenteSha256=hashlib.sha256((ROOT / 'datos/cdss_farmacia_excel.xlsx').read_bytes()).hexdigest())
    # categoriaAlergia se conserva como dato de origen; las reglas usan subsuncion en SNOMED CT.
    catalog.update(terminologia='snomed.json', notaCategoriaAlergia='Dato de origen del Excel; la regla de alergia usa subsuncion en SNOMED CT')
    rules = [('alergia-medicamento', 'Alergia', 'Posible alergia: revisar la prescripcion'),
             ('dosis-medicamento', 'DosisFueraDeRango', 'Dosis fuera del rango didactico: revisar la prescripcion'),
             ('interaccion-medicamento', 'Interaccion', 'Posible interaccion: revisar la prescripcion')]
    catalog['reglas'] = [dict(id=id, version=VERSION, estado='draft', codigoAlerta=id.upper().replace('-', '_'),
                              expresion=expr, mensaje=msg, card=f'fhir/PlanDefinition-{id}.json') for id, expr, msg in rules]
    # Mantener el codigo del primer contrato local.
    catalog['reglas'][0]['codigoAlerta'] = 'ALERGIA_MEDICAMENTO'
    save(GUIDE / 'catalogo.json', catalog)
    cql = snomed_cql(meds, interactions, sct)
    (GUIDE / 'cql').mkdir(exist_ok=True)
    (GUIDE / 'cql/AlertasMedicamentos.cql').write_text(cql, encoding='utf-8')
    library = artifact('Library', 'AlertasMedicamentos', 'AlertasMedicamentos', 'Logica de alertas didacticas', 'ccg-card-library')
    library.update(type=concept('http://terminology.hl7.org/CodeSystem/library-type', 'logic-library'),
                   relatedArtifact=[dict(type='depends-on', display='SNOMED CT, resuelto en tiempo de ejecucion por terminologyEndpoint', resource=SCT + '|' + sct['version'])],
                   content=[dict(contentType='text/cql', data=base64.b64encode(cql.encode()).decode())])
    save(FHIR / 'Library-alertas-medicamentos.json', library)
    folder = artifact('PlanDefinition', 'alertas-medicamentos', 'AlertasMedicamentos', 'Alertas didacticas de medicamentos', 'ccg-card-folder')
    folder.update(type=concept('http://terminology.hl7.org/CodeSystem/plan-definition-type', 'clinical-protocol'), action=[])
    for id, expr, message in rules:
        ad = artifact('ActivityDefinition', id + '-actividad', expr + 'Actividad', message)
        ad['meta'] = {'profile': ['http://hl7.org/fhir/uv/cpg/StructureDefinition/cpg-computableactivity']}
        # Alerta al profesional: CommunicationRequest como accion CPG del prototipo.
        # No se declara Provide Information: ese perfil se dirige al paciente.
        ad.update(kind='CommunicationRequest', intent='proposal', code=concept(BASE + '/CodeSystem/alertas', id))
        save(FHIR / f'ActivityDefinition-{id}.json', ad)
        card = artifact('PlanDefinition', id, expr + 'Regla', message)
        card['meta'] = {'profile': ['http://hl7.org/fhir/uv/cpg/StructureDefinition/cpg-computableplandefinition']}
        card.update(type=concept('http://terminology.hl7.org/CodeSystem/plan-definition-type', 'eca-rule'),
                    library=[library['url'] + '|' + VERSION],
                    relatedArtifact=[dict(type='documentation', label='Datos didacticos del Excel', url=BASE + '/fuentes/cdss-farmacia')],
                    # Trigger CDS Hooks: HAPI publica la regla como servicio order-select en /cds-services.
                    action=[dict(id=id + '-alerta', title=message, trigger=[dict(type='named-event', name='order-select')],
                                 condition=[dict(kind='applicability', expression=dict(language='text/cql-identifier', expression=expr))],
                                 definitionCanonical=ad['url'] + '|' + VERSION)])
        save(FHIR / f'PlanDefinition-{id}.json', card)
        folder['action'].append(dict(id=id, definitionCanonical=card['url'] + '|' + VERSION))
    save(FHIR / 'PlanDefinition-alertas-medicamentos.json', folder)
    for id, name, entries in [
        ('medicamentos', 'MedicamentosLocales', [(m['codigo'], m['nombre']) for m in meds]),
        ('alertas', 'AlertasLocales', [(id, msg) for id, _, msg in rules])
    ]:
        cs = artifact('CodeSystem', id, name, 'Codigos locales: ' + id)
        cs.update(content='complete', caseSensitive=True, concept=[dict(code=c, display=d) for c, d in entries])
        save(FHIR / f'CodeSystem-{id}.json', cs)
    # Las categorias de alergia se reemplazan por subsuncion en SNOMED CT.
    for stale in (FHIR / 'CodeSystem-categorias-alergia.json', ROOT / 'paquetes/alertas-medicamentos/CodeSystem-categorias-alergia.json'):
        stale.unlink(missing_ok=True)
    old = json.loads((ROOT / 'ejemplos/alergia/casos.json').read_text(encoding='utf-8'))
    old['version'] = VERSION
    save(ROOT / 'ejemplos/alergia/casos.json', old)
    # Cada caso usa IDs diferentes para evitar contaminacion entre pacientes.
    scenarios = [
        ('alergia-positiva', 'amoxicilina', 'penicilina', 70, 1500, None, ['alergia-medicamento']),
        ('negativo', 'amoxicilina', 'aines', 70, 1500, None, []),
        ('dosis-positiva', 'amoxicilina', 'aines', 70, 5000, None, ['dosis-medicamento']),
        ('interaccion-positiva', 'ibuprofeno', 'penicilina', 70, 500, 'warfarina', ['interaccion-medicamento']),
        ('dosis-minima', 'amoxicilina', 'aines', 70, 1400, None, []),
        ('dosis-maxima', 'amoxicilina', 'aines', 70, 2800, None, []),
        ('dosis-baja', 'amoxicilina', 'aines', 70, 1399, None, ['dosis-medicamento']),
        ('interaccion-inversa', 'warfarina', 'penicilina', 70, 7, 'ibuprofeno', ['interaccion-medicamento']),
        ('multiples-alertas', 'ibuprofeno', 'aines', 70, 5000, 'warfarina', ['alergia-medicamento','dosis-medicamento','interaccion-medicamento'])]
    # Casos SNOMED CT: formas del alergeno, subsuncion, combinaciones y datos ausentes.
    ca = {k: ('sct', *v) for k, v in sct['casosAdicionales'].items()}
    scenarios += [
        ('alergia-hallazgo', 'amoxicilina', ca['alergiaHallazgo'], 70, 1500, None, ['alergia-medicamento']),
        ('alergia-producto', ca['amoxicilinaClavulanico'], ('sct', *sct['medicamentos']['amoxicilina']['productoPrueba']), 70, 1500, None, ['alergia-medicamento']),
        ('alergia-sin-reactividad-cruzada', 'ampicilina', ('sct', '372687004', 'Amoxicillin'), 70, 2000, None, []),
        ('alergia-via-local', ca['colirioPenicilina'], 'penicilina', 70, 1, None, []),
        ('alergia-refutada', 'amoxicilina', 'penicilina', 70, 1500, None, [], {'refutada': True}),
        ('alergia-ciprofloxacino', 'ciprofloxacino', ('sct', '372840008', 'Ciprofloxacin'), 70, 1000, None, ['alergia-medicamento']),
        ('sin-alergias', 'amoxicilina', None, 70, 1500, None, []),
        ('sin-peso', 'amoxicilina', 'aines', None, 5000, None, []),
        ('fuera-de-la-guia', ca['amlodipina'], 'penicilina', 70, 5, 'warfarina', []),
        ('dosis-producto-combinado', ca['amoxicilinaClavulanico'], 'aines', 70, 5000, None, ['dosis-medicamento']),
        ('interaccion-producto-combinado', ca['amoxicilinaOmeprazolRifabutina'], 'aines', 70, 1500, 'warfarina', ['interaccion-medicamento'])]
    # Oraculo independiente: resultados guardados en el Excel original.
    for row in list(w['Prescripciones'].values)[1:]:
        if not row[0]:
            continue
        expected = []
        if row[8] == 'ALERGIA':
            expected.append('alergia-medicamento')
        if row[11] == 'FUERA DE RANGO':
            expected.append('dosis-medicamento')
        if row[14] in ('Alto', 'Medio', 'Bajo'):
            expected.append('interaccion-medicamento')
        scenarios.append((f'excel-{row[0]:02d}', code(row[5]), code(row[3]), row[2], row[6],
                          None if row[4] == 'Ninguno' else code(row[4]), expected))
    def medication(drug):
        # Codigo local: producto de prueba SNOMED CT y el codigo local como alias de transicion.
        if isinstance(drug, tuple):
            return dict(coding=[dict(system=SCT, code=drug[1], display=drug[2])])
        cd, display = sct['medicamentos'][drug]['productoPrueba']
        return dict(coding=[dict(system=SCT, code=cd, display=display), dict(system=BASE + '/CodeSystem/medicamentos', code=drug)])
    def allergen(allergy):
        sctid, display = allergy[1:] if isinstance(allergy, tuple) else sct['alergias'][allergy]
        return dict(coding=[dict(system=SCT, code=sctid, display=display)])
    for name, drug, allergy, weight, dose, active, expected, *extra in scenarios:
        options = extra[0] if extra else {}
        patient = dict(resourceType='Patient', id=name, name=[dict(text='Paciente sintetico ' + name)])
        encounter = dict(resourceType='Encounter', id=name, status='in-progress',
                         **{'class': dict(system='http://terminology.hl7.org/CodeSystem/v3-ActCode', code='AMB')}, subject=dict(reference='Patient/' + name))
        def request(id, drug, status, intent):
            return dict(resourceType='MedicationRequest', id=id, status=status, intent=intent,
                        medicationCodeableConcept=medication(drug),
                        subject=dict(reference='Patient/' + name), encounter=dict(reference='Encounter/' + name))
        proposal = request(name, drug, 'draft', 'proposal')
        proposal['dosageInstruction'] = [dict(doseAndRate=[dict(doseQuantity=dict(value=dose, unit='mg', system='http://unitsofmeasure.org', code='mg'))])]
        resources = [patient, encounter]
        if allergy:
            resources.append(dict(resourceType='AllergyIntolerance', id=name,
                clinicalStatus=concept('http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical', 'active'),
                verificationStatus=concept('http://terminology.hl7.org/CodeSystem/allergyintolerance-verification', 'refuted' if options.get('refutada') else 'confirmed'),
                code=allergen(allergy), patient=dict(reference='Patient/' + name)))
        if weight:
            resources.append(dict(resourceType='Observation', id=name, status='final', code=concept('http://loinc.org', '29463-7'),
                 subject=dict(reference='Patient/' + name), valueQuantity=dict(value=weight, unit='kg', system='http://unitsofmeasure.org', code='kg')))
        resources.append(proposal)
        if active:
            resources.append(request(name + '-actual', active, 'active', 'order'))
        bundle = dict(resourceType='Bundle', type='collection', entry=[dict(fullUrl=f'http://localhost:8080/fhir/{r["resourceType"]}/{r["id"]}', resource=r) for r in resources])
        params = dict(resourceType='Parameters', parameter=[dict(name='subject', valueString='Patient/' + name),
                     dict(name='encounter', valueString='Encounter/' + name), dict(name='data', resource=bundle)])
        save(ROOT / f'ejemplos/fhir/{name}.json', params)
        save(ROOT / f'ejemplos/esperados/{name}.json', dict(cards=expected))
    # Paquete NPM FHIR: package.json y recursos directamente en la raiz del paquete.
    package = ROOT / 'paquetes/alertas-medicamentos'
    package.mkdir(parents=True, exist_ok=True)
    for file in FHIR.glob('*.json'):
        save(package / file.name, json.loads(file.read_text(encoding='utf-8')))
    ig = artifact('ImplementationGuide', 'alertas-medicamentos', 'AlertasMedicamentosIG', 'Paquete didactico de alertas')
    ig.update(packageId='org.example.ccg.alertas', license='not-open-source', fhirVersion=['4.0.1'],
              dependsOn=[dict(uri='https://profiles.ihe.net/QRPH/CCG/ImplementationGuide/ihe.qrph.ccg', packageId='ihe.qrph.ccg', version='1.0.0')])
    save(package / 'ImplementationGuide-alertas-medicamentos.json', ig)
    save(package / 'package.json', dict(name='org.example.ccg.alertas', version=VERSION, type='fhir.ig',
         title='Alertas de medicamentos', description='Prototipo didactico IHE CCG con reglas de alergia dosis e interacciones',
         keywords=['fhir', 'ccg', 'alertas'], fhirVersions=['4.0.1'], canonical=BASE,
         dependencies={'ihe.qrph.ccg': '1.0.0'}, files=['*.json'], license='UNLICENSED'))
    print(f'Generados {len(meds)} medicamentos, {len(interactions)} interacciones y {len(scenarios)} escenarios.')

if __name__ == '__main__':
    build()
