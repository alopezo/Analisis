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
VERSION = '0.2.4'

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
                  date='2026-12-07', publisher='CCG IHE - prototipo didactico')
    if profile:
        result['meta'] = {'profile': [CCG + profile]}
    result['text'] = {'status': 'generated', 'div': '<div xmlns="http://www.w3.org/1999/xhtml"><p>' + html.escape(title) + '</p><p>Version ' + VERSION + '. Borrador didactico; datos ficticios.</p></div>'}
    return result

def build():
    w = openpyxl.load_workbook(ROOT / 'datos/cdss_farmacia_excel.xlsx', read_only=True, data_only=True)
    meds = [dict(codigo=code(r[0]), nombre=r[0], categoriaAlergia=code(r[1]),
                 dosisMinMgKg=r[2], dosisMaxMgKg=r[3], origen=f'Medicamentos_Referencia!A{i}:D{i}')
            for i, r in enumerate(list(w.worksheets[0].values)[1:], 2) if r[0]]
    interactions = [dict(a=code(r[0]), b=code(r[1]), riesgo=r[2], descripcion=r[3], origen=f'Interacciones!A{i}:E{i}')
                    for i, r in enumerate(list(w.worksheets[1].values)[1:], 2) if r[0]]
    catalog = json.loads((GUIDE / 'catalogo.json').read_text(encoding='utf-8'))
    catalog.update(version=VERSION, medicamentos=meds, interacciones=interactions,
                   fuenteSha256=hashlib.sha256((ROOT / 'datos/cdss_farmacia_excel.xlsx').read_bytes()).hexdigest())
    rules = [('alergia-medicamento', 'Alergia', 'Posible alergia: revisar la prescripcion'),
             ('dosis-medicamento', 'DosisFueraDeRango', 'Dosis fuera del rango didactico: revisar la prescripcion'),
             ('interaccion-medicamento', 'Interaccion', 'Posible interaccion: revisar la prescripcion')]
    catalog['reglas'] = [dict(id=id, version=VERSION, estado='draft', codigoAlerta=id.upper().replace('-', '_'),
                              expresion=expr, mensaje=msg, card=f'fhir/PlanDefinition-{id}.json') for id, expr, msg in rules]
    # Mantener el codigo del primer contrato local.
    catalog['reglas'][0]['codigoAlerta'] = 'ALERGIA_MEDICAMENTO'
    save(GUIDE / 'catalogo.json', catalog)
    cases = '\n'.join(f"    when '{m['codigo']}' then '{m['categoriaAlergia']}'" for m in meds)
    minimum = '\n'.join(f"    when '{m['codigo']}' then {m['dosisMinMgKg']}" for m in meds)
    maximum = '\n'.join(f"    when '{m['codigo']}' then {m['dosisMaxMgKg']}" for m in meds)
    pairs = '\n    or '.join(f"((Propuesto = '{i['a']}' and exists (Actuales M where M = '{i['b']}')) or (Propuesto = '{i['b']}' and exists (Actuales M where M = '{i['a']}')))" for i in interactions)
    cql = f'''library AlertasMedicamentos version '{VERSION}'
using FHIR version '4.0.1'
context Patient

define Solicitud:
  First([MedicationRequest] M where M.status.value = 'draft' and M.intent.value = 'proposal')
define CodigosPropuestos:
  (Solicitud.medication as FHIR.CodeableConcept).coding
define Propuesto:
  First(CodigosPropuestos C where C.system.value = '{BASE}/CodeSystem/medicamentos').code.value
define Categoria:
  case Propuesto
{cases}
    else null
  end
define Alergia:
  Categoria is not null and Categoria != 'ninguna' and
  exists ([AllergyIntolerance] A where
    exists (A.clinicalStatus.coding S where S.code.value = 'active') and
    exists (A.code.coding C where C.system.value = '{BASE}/CodeSystem/categorias-alergia' and C.code.value = Categoria))
define Peso:
  (First([Observation] O where exists (O.code.coding C where C.system.value = 'http://loinc.org' and C.code.value = '29463-7')).value as FHIR.Quantity).value.value
define Dosis:
  First(First(Solicitud.dosageInstruction).doseAndRate).dose.value.value
define Minimo:
  case Propuesto
{minimum}
    else null
  end
define Maximo:
  case Propuesto
{maximum}
    else null
  end
define DosisFueraDeRango:
  Peso > 0 and Dosis is not null and Minimo is not null and Maximo is not null
    and (Dosis < Peso * Minimo or Dosis > Peso * Maximo)
define Actuales:
  [MedicationRequest] M where M.status.value = 'active'
    return First(((M.medication as FHIR.CodeableConcept).coding) C where C.system.value = '{BASE}/CodeSystem/medicamentos').code.value
define Interaccion:
  {pairs}
'''
    (GUIDE / 'cql').mkdir(exist_ok=True)
    (GUIDE / 'cql/AlertasMedicamentos.cql').write_text(cql, encoding='utf-8')
    library = artifact('Library', 'AlertasMedicamentos', 'AlertasMedicamentos', 'Logica de alertas didacticas', 'ccg-card-library')
    library.update(type=concept('http://terminology.hl7.org/CodeSystem/library-type', 'logic-library'),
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
                    action=[dict(id=id + '-alerta', title=message, condition=[dict(kind='applicability', expression=dict(language='text/cql-identifier', expression=expr))],
                                 definitionCanonical=ad['url'] + '|' + VERSION)])
        save(FHIR / f'PlanDefinition-{id}.json', card)
        folder['action'].append(dict(id=id, definitionCanonical=card['url'] + '|' + VERSION))
    save(FHIR / 'PlanDefinition-alertas-medicamentos.json', folder)
    for id, name, entries in [
        ('medicamentos', 'MedicamentosLocales', [(m['codigo'], m['nombre']) for m in meds]),
        ('categorias-alergia', 'CategoriasAlergiaLocales', [(c, c) for c in sorted({m['categoriaAlergia'] for m in meds})]),
        ('alertas', 'AlertasLocales', [(id, msg) for id, _, msg in rules])
    ]:
        cs = artifact('CodeSystem', id, name, 'Codigos locales: ' + id)
        cs.update(content='complete', caseSensitive=True, concept=[dict(code=c, display=d) for c, d in entries])
        save(FHIR / f'CodeSystem-{id}.json', cs)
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
    for name, drug, allergy, weight, dose, active, expected in scenarios:
        patient = dict(resourceType='Patient', id=name, name=[dict(text='Paciente sintetico ' + name)])
        encounter = dict(resourceType='Encounter', id=name, status='in-progress',
                         **{'class': dict(system='http://terminology.hl7.org/CodeSystem/v3-ActCode', code='AMB')}, subject=dict(reference='Patient/' + name))
        def request(id, drug, status, intent):
            return dict(resourceType='MedicationRequest', id=id, status=status, intent=intent,
                        medicationCodeableConcept=concept(BASE + '/CodeSystem/medicamentos', drug),
                        subject=dict(reference='Patient/' + name), encounter=dict(reference='Encounter/' + name))
        proposal = request(name, drug, 'draft', 'proposal')
        proposal['dosageInstruction'] = [dict(doseAndRate=[dict(doseQuantity=dict(value=dose, unit='mg', system='http://unitsofmeasure.org', code='mg'))])]
        resources = [patient, encounter, dict(resourceType='AllergyIntolerance', id=name,
            clinicalStatus=concept('http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical', 'active'),
            verificationStatus=concept('http://terminology.hl7.org/CodeSystem/allergyintolerance-verification', 'confirmed'),
            code=concept(BASE + '/CodeSystem/categorias-alergia', allergy), patient=dict(reference='Patient/' + name)),
            dict(resourceType='Observation', id=name, status='final', code=concept('http://loinc.org', '29463-7'),
                 subject=dict(reference='Patient/' + name), valueQuantity=dict(value=weight, unit='kg', system='http://unitsofmeasure.org', code='kg')),
            proposal]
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
