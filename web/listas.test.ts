// Calibración de las palabras clave `[buscar]` de las listas MCER reales (assets/mcer/*.md, solo lectura).
// Cada caso es un temario de una unidad con la línea en `grammar`.
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const T = require('./temarios.js');

const NIVELES = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const puntos = new Map<string, string>();
const senales = new Map<string, string[]>();
for (const n of NIVELES) {
  const l = T.leerLista(fs.readFileSync(path.join(__dirname, '..', 'assets', 'mcer', `${n}.md`), 'utf8'), n);
  if (!l.ok) throw new Error(`${n}: ${l.error}`);
  for (const [k, v] of l.puntos) puntos.set(k, v);
  for (const [k, v] of l.senales) senales.set(k, v);
}
const tem = (nivel: string, linea: string) => ({level: nivel, modules: [{title: 'M', units: [{title: 'U', grammar: linea, vocabulary: ''}]}]});
const cob = (nivel: string, linea: string) => T.cobertura(tem(nivel, linea), senales, puntos, nivel);

// Líneas normales de temarios que NO deben dar «otro nivel».
const SIN_OTRO: [string, string][] = [
  ['A1', 'Introduce yourself'], ['A1', 'Talk about yourself'], ['A1', 'School subjects: maths, educación física'],
  ['A1', 'Education and school'], ['A1', 'Exam practice: exams'], ['A1', 'Healthy habits'], ['A1', 'Hábitos saludables'],
  ['A1', 'Saludos: registro formal e informal'], ['A1', 'Formal and informal register'],
  ['A1', 'Preguntas: inversión sujeto-verbo'], ['A1', 'Future forms: going to'], ['A1', 'Will or going to'],
  ['A1', 'Orden de los adjetivos'], ['A1', 'Negative questions'], ['A1', 'Preguntas negativas'], ['A1', 'The same as'],
  ['A1', 'Several, many'], ['A1', 'Look + adjective: you look tired'], ['A1', 'Firstly, then, finally'],
  ['A1', 'Family: mother-in-law'], ['A1', 'Press the button'], ['A1', 'Free time: watch TV, the news'],
  ['A1', 'Film genres'], ['A1', 'Reviews'], ['A1', 'Environment: animals'], ['A1', 'Sports: tennis court'],
  ['A1', 'Revise if needed'], ['A1', "You can't have sweets"], ['A1', 'Not all verbs are regular'],
  ['A1', 'Compare with those of your partner'], ['A1', 'Let them play'], ['A1', 'Jobs: suffixes -er'],
  ['A1', 'Voz pasiva'], ['A1', 'Condicionales'], ['A1', 'Estilo indirecto'], ['A1', 'Passive voice'],
  ['A1', 'Conditionals'], ['A1', 'Reported speech'], ['A1', 'Relative clauses'], ['A1', 'Oraciones de relativo'],
  ['A1', 'Idioms, modismos, expresiones idiomáticas'],
  ['A2', 'Greetings: registro formal e informal'], ['A2', 'Preguntas: inversión del auxiliar'],
  ['A2', 'Sports places: tennis court, pitch'], ['A2', 'Health and wellbeing'], ['A2', 'Word families'],
  ['A2', 'Rules: you must have a passport'], ['A2', 'Advice: should, had better'], ['A2', 'Advertising and shopping'],
  ['A2', 'The problem is...'], ['A2', '-ing as subject: Swimming is fun'],
  ['B1', 'Not all'], ['B1', 'Make and let: let them'], ['B1', 'Whatever, whenever, wherever'],
  ['B1', 'Linkers: however, nevertheless'], ['B1', 'Superlatives: by far the best'],
  ['B1', 'School subjects: psychology, economics'], ['B1', 'Want someone to (subjuntivo en español)'],
  ['B1', 'Sayings and idioms'], ['B1', "Used to (didn't use to / used not to)"], ['B1', 'Ought to / ought not to'],
  ['B1', 'Present perfect for news'],
  ['B2', 'Perfect participle: having done, having been'], ['B2', 'Inversion: no sooner, hardly had'],
  ['B2', 'Conditionals: provided that, on condition that, as long as'], ['B2', 'News vocabulary: allegedly, reportedly'],
  // `many a` (C2) no casa en plural: «as many as» es comparación normal
  ['A1', 'Quantifiers: how many, as many as you like'], ['A2', 'Comparisons: as ... as; as many as / as much as'],
];

// Formas normales de escribir un punto que SÍ deben cubrirlo (no falta).
const CUBRE: [string, string, string][] = [
  ['A1', 'Verb be', 'A1-G1'], ['A1', 'Present tense of be: am, is, are', 'A1-G1'],
  ['A1', 'Pronouns: I, you, he, she', 'A1-G2'], ['A1', 'Possessive determiners: my, your', 'A1-G3'],
  ['A1', 'Past tense: went, saw', 'A1-G23'], ['A1', 'Joining ideas: and, but, or', 'A1-G26'],
  ['A1', 'Describing people: appearance', 'A1-V7'], ['A1', 'Free-time activities', 'A1-V13'],
  ['A1', 'School objects: pen, pencil', 'A1-V15'], ['A1', 'Classroom items', 'A1-V15'],
  ['A1', 'Here, there, now, today', 'A1-G28'], ['A1', 'Present Simple (affirmative, negative, questions)', 'A1-G11'],
  ['A1', "Can/can't for ability", 'A1-G14'], ['A1', 'Family members', 'A1-V6'], ['A1', 'Transport: by bus', 'A1-V16'],
  ['A1', "I'd like a coffee", 'A1-G20'], ['A1', 'Will for decisions', 'A1-G27'],
  ['A1', 'Daily routines', 'A1-V12'],
  ['A2', 'Adjectives ending in -ed and -ing', 'A2-V14'], ['A2', "Possessive case: Anna's car", 'A2-G15'],
  ['A2', 'Present continuous for the future', 'A2-G6'], ['A2', 'Voz pasiva', 'A2-G33'],
  ['A2', 'Condicionales', 'A2-G28'], ['A2', 'Estilo indirecto', 'A2-G32'], ['A2', 'Relative clauses', 'A2-G29'],
];

describe('listas MCER reales: calibración de [buscar]', () => {
  it.each(SIN_OTRO)('%s «%s» no da otro nivel', (nivel, linea) => {
    expect(cob(nivel, linea).otroNivel.map((o: any) => `${o.criterio} «${o.palabra}»`)).toEqual([]);
  });
  it.each(CUBRE)('%s «%s» cubre %s', (nivel, linea, id) => {
    expect(senales.has(id)).toBe(true);
    expect(cob(nivel, linea).faltas.map((f: any) => f.criterio)).not.toContain(id);
  });
  it('control: gramática de verdad de dos niveles más arriba sí da otro nivel', () => {
    expect(cob('A1', 'Second conditional').otroNivel.map((o: any) => o.criterio)).toEqual(['B1-G8']);
    expect(cob('A1', 'Present perfect continuous').otroNivel.map((o: any) => o.criterio)).toEqual(['B1-G1']);
    expect(cob('A2', 'Causative: have something done').otroNivel.map((o: any) => o.criterio)).toEqual(['B2-G4']);
  });
  it('ningún [buscar] queda sin leer (debe ir al final de la línea)', () => {
    for (const n of NIVELES) {
      for (const linea of fs.readFileSync(path.join(__dirname, '..', 'assets', 'mcer', `${n}.md`), 'utf8').split(/\r?\n/)) {
        const m = /^- ([A-C][12]-[PGV]\d+):/.exec(linea);
        if (m && linea.includes('[buscar')) expect(senales.has(m[1]), m[1]).toBe(true);
      }
    }
  });
});

describe('reDePalabra', () => {
  it('una palabra vacía nunca coincide (y no se cuelga)', () => {
    expect(T.reDePalabra('').test('hello world')).toBe(false);
    expect(T.reDePalabra('').test('')).toBe(false);
    expect(T.reDePalabra('world').test('hello world')).toBe(true);
  });
});
