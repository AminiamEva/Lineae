import test from 'node:test';
import assert from 'node:assert/strict';
import {graphicsOutputDirectory} from '../apps/web/src/project/reference-paths.mjs';

const graphicx = '\\documentclass{article}\n\\usepackage{graphicx}\n';

test('first literal graphicspath entry is the inserted-figure directory', () => {
  assert.equal(
    graphicsOutputDirectory(graphicx + '\\graphicspath{{figures/}{alt/}}\n', {ownerPath: 'main.tex'}),
    'figures');
  assert.equal(
    graphicsOutputDirectory(graphicx + '\\graphicspath{{assets/figures/}}\n', {ownerPath: 'main.tex'}),
    'assets/figures');
});

test('graphicspath entries resolve relative to the owning file', () => {
  assert.equal(
    graphicsOutputDirectory(graphicx + '\\graphicspath{{figures/}}\n', {ownerPath: 'book/main.tex'}),
    'book/figures');
  assert.equal(
    graphicsOutputDirectory(graphicx + '\\graphicspath{{../assets/}}\n', {ownerPath: 'book/main.tex'}),
    'assets');
});

test('without a usable graphicspath the project root is used', () => {
  assert.equal(graphicsOutputDirectory(graphicx, {ownerPath: 'main.tex'}), '');
  assert.equal(graphicsOutputDirectory(graphicx + '\\graphicspath{{}}\n', {ownerPath: 'main.tex'}), '');
});

test('dynamic or escaping graphicspath declarations are not guessed', () => {
  assert.equal(
    graphicsOutputDirectory(graphicx + '\\graphicspath{\\dir}\n', {ownerPath: 'main.tex'}),
    '', 'a macro-valued graphicspath stays at the root');
  assert.equal(
    graphicsOutputDirectory(graphicx + '\\graphicspath{{/abs/}}\n', {ownerPath: 'main.tex'}),
    '', 'an absolute graphicspath stays at the root');
  assert.equal(
    graphicsOutputDirectory(graphicx + '\\graphicspath{{../outside/}}\n', {ownerPath: 'main.tex'}),
    '', 'an entry that escapes the project root stays at the root');
});

test('commented graphicspath declarations are ignored', () => {
  assert.equal(
    graphicsOutputDirectory(graphicx + '% \\graphicspath{{secret/}}\n', {ownerPath: 'main.tex'}),
    '');
});
