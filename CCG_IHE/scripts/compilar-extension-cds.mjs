// Compila la extension de CDS Hooks (extensiones/cds-hooks/src) contra los JARs de la misma imagen HAPI
// fijada en infra/compose.yaml. Deja las clases en extensiones/cds-hooks/classes, que el compose monta en
// /app/extra-classes. Solo requiere Docker. Uso: node scripts/compilar-extension-cds.mjs
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const compose = fs.readFileSync(path.join(root, 'infra/compose.yaml'), 'utf8');
const hapi = compose.match(/image:\s*(hapiproject\/hapi@sha256:[0-9a-f]+)/)?.[1];
if (!hapi) throw Error('No se encontro la imagen HAPI en infra/compose.yaml');
const jdk = 'eclipse-temurin@sha256:e96f80a2a47215f3bab2927bbdae032cbd0bee7a402a5efd0a6b55e8dc55771a';
const extension = path.join(root, 'extensiones/cds-hooks');
const build = path.join(root, 'tmp/hapi-war');
const run = (cmd, args) => execFileSync(cmd, args, {stdio: ['ignore', 'pipe', 'inherit']}).toString().trim();

fs.mkdirSync(build, {recursive: true});
const war = path.join(build, 'main.war');
const marca = path.join(build, 'imagen.txt');
if (!fs.existsSync(war) || !fs.existsSync(marca) || fs.readFileSync(marca, 'utf8') !== hapi) {
  console.log('Extrayendo main.war de ' + hapi);
  const id = run('docker', ['create', hapi]);
  try { run('docker', ['cp', `${id}:/app/main.war`, war]); } finally { run('docker', ['rm', id]); }
  fs.writeFileSync(marca, hapi);
}
fs.rmSync(path.join(extension, 'classes'), {recursive: true, force: true});
fs.mkdirSync(path.join(extension, 'classes'));
console.log('Compilando con ' + jdk);
run('docker', ['run', '--rm', '-v', `${build}:/war:ro`, '-v', `${extension}:/ext`, jdk, 'sh', '-c',
  'set -e; mkdir -p /tmp/w && cd /tmp/w && jar xf /war/main.war WEB-INF/lib WEB-INF/classes && '
  + 'javac --release 21 -Xlint:-options -cp "WEB-INF/lib/*:WEB-INF/classes" -d /ext/classes $(find /ext/src -name "*.java")']);
const clases = fs.readdirSync(path.join(extension, 'classes'), {recursive: true}).filter(f => String(f).endsWith('.class'));
console.log(`${clases.length} clases en extensiones/cds-hooks/classes`);
