const vscode = require('vscode');

const TYPE_SIZES = {
  char: 1,
  bool: 1,
  short: 2,
  int: 4,
  float: 4,
  long: 8,
  double: 8
};

function analyzeCode(text) {
  let noStrings = text.replace(/"[^"]*"/g, '""');
  noStrings = noStrings.replace(/'[^']*'/g, "''");

  const comments = noStrings.match(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g) || [];
  let commentLines = 0;
  for (let i = 0; i < comments.length; i++) {
    commentLines += comments[i].split('\n').length;
  }

  let clean = noStrings.replace(/\/\*[\s\S]*?\*\//g, '');
  clean = clean.replace(/\/\/[^\n]*/g, '');

  const varsMap = {};
  const constRe = /\b(?:const\s+)?(?:char|short|int|long|float|double)\s+([A-Za-z_]\w*)\s*=\s*(\d+)\b/g;
  let m;
  while ((m = constRe.exec(clean)) !== null) {
    varsMap[m[1]] = Number(m[2]);
  }

  let variables = 0;
  let memory = 0;
  const varRe = /\b(char|bool|short|int|float|long|double)\s*(\*)?\s*[A-Za-z_]\w*(?:\[(\d+)\])?\s*(?=[;=,])/g;

  while ((m = varRe.exec(clean)) !== null) {
    variables++;
    const typeName = m[1];
    const isPointer = Boolean(m[2]);
    const arrayLen = m[3] ? Number(m[3]) : 1;

    const size = isPointer ? 8 : TYPE_SIZES[typeName];
    memory += size * arrayLen;
  }

  let dynamicMemory = 0;
  const newRe = /\bnew\s+(char|bool|short|int|float|long|double)(?:\s*\[\s*(\d+|[A-Za-z_]\w*)\s*\])?/g;

  while ((m = newRe.exec(clean)) !== null) {
    const typeName = m[1];
    const rawSize = m[2];
    let arrSize = 1;

    if (rawSize) {
      if (/^\d+$/.test(rawSize)) {
        arrSize = Number(rawSize);
      } else {
        arrSize = varsMap[rawSize] || 0;
      }
    }

    dynamicMemory += TYPE_SIZES[typeName] * arrSize;
  }

  const mallocRe = /\bmalloc\s*\(\s*(\d+)\s*\)/g;
  while ((m = mallocRe.exec(clean)) !== null) {
    dynamicMemory += Number(m[1]);
  }

  const functions = (clean.match(/\b\w+\s+\w+\s*\([^;{}]*\)\s*\{/g) || []).length;
  const ifs = (clean.match(/\bif\s*\(/g) || []).length;
  const fors = (clean.match(/\bfor\s*\(/g) || []).length;
  const whiles = (clean.match(/\bwhile\s*\(/g) || []).length;

  const newCount = (clean.match(/\bnew\b/g) || []).length;
  const deleteCount = (clean.match(/\bdelete(?:\s*\[\s*\])?\s+[A-Za-z_]\w*\s*;/g) || []).length;
  const mallocCount = (clean.match(/\bmalloc\s*\(/g) || []).length;
  const freeCount = (clean.match(/\bfree\s*\(\s*[A-Za-z_]\w*\s*\)/g) || []).length;

  const rawLines = text.split('\n');
  let maxLineLength = 0;
  for (let i = 0; i < rawLines.length; i++) {
    if (rawLines[i].length > maxLineLength) {
      maxLineLength = rawLines[i].length;
    }
  }

  return {
    lines: rawLines.length,
    commentLines: commentLines,
    functions: functions,
    variables: variables,
    ifs: ifs,
    loops: fors + whiles,
    maxLineLength: maxLineLength,
    newCount: newCount,
    deleteCount: deleteCount,
    mallocCount: mallocCount,
    freeCount: freeCount,
    hasLeak: newCount > deleteCount || mallocCount > freeCount,
    memory: memory,
    dynamicMemory: dynamicMemory,
    totalMemory: memory + dynamicMemory
  };
}

function activate(context) {
  const output = vscode.window.createOutputChannel('Code Statistics');

  function showStats(doc) {
    if (!doc || doc.languageId !== 'cpp') {
      return;
    }

    const s = analyzeCode(doc.getText());
    let leakText = 'Не используется';
    if (s.newCount > 0 || s.mallocCount > 0) {
      leakText = s.hasLeak ? 'Возможна утечка памяти' : 'Нет утечки';
    }

    output.clear();
    output.appendLine('=== Статистика C++ кода ===');
    output.appendLine(`Строк всего: ${s.lines}`);
    output.appendLine(`Строк с комментариями: ${s.commentLines}`);
    output.appendLine(`Функций: ${s.functions}`);
    output.appendLine(`Переменных: ${s.variables}`);
    output.appendLine(`Условий if: ${s.ifs}`);
    output.appendLine(`Циклов (for/while): ${s.loops}`);
    output.appendLine(`Макс. длина строки: ${s.maxLineLength} симв.`);
    output.appendLine('');
    output.appendLine('=== Память ===');
    output.appendLine(`Статическая память: ${s.memory} байт`);
    output.appendLine(`Динамическая память: ${s.dynamicMemory} байт`);
    output.appendLine(`new: ${s.newCount}, delete: ${s.deleteCount}`);
    output.appendLine(`malloc: ${s.mallocCount}, free: ${s.freeCount}`);
    output.appendLine(`Утечки: ${leakText}`);
    output.appendLine(`Всего памяти: ${s.totalMemory} байт`);
  }

  const cmd = vscode.commands.registerCommand('codeStatistics.analyze', () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.languageId !== 'cpp') {
      vscode.window.showWarningMessage('Откройте файл C++');
      return;
    }

    output.show(true);
    showStats(editor.document);
  });

  const onEdit = vscode.workspace.onDidChangeTextDocument(e => {
    const activeDoc = vscode.window.activeTextEditor && vscode.window.activeTextEditor.document;
    if (e.document === activeDoc) {
      showStats(e.document);
    }
  });

  const onSwitch = vscode.window.onDidChangeActiveTextEditor(e => {
    if (e) {
      showStats(e.document);
    }
  });

  context.subscriptions.push(output, cmd, onEdit, onSwitch);
}

function deactivate() {}

module.exports = { activate, deactivate, analyzeCode };
