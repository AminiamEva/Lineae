import test from 'node:test';
import assert from 'node:assert/strict';
import {fileConflictKind,writeBrowserFile} from '../apps/web/src/editor/file-write.mjs';
function handle(byte=1){
  const calls=[];
  return {calls,getFile:async()=>new Blob([Uint8Array.of(byte)]),
    createWritable:async()=>({write(data){calls.push(new Uint8Array(data)[0]);},close(){calls.push('close');},abort(){calls.push('abort');}})};
}

test("共享写锁等待中调用方修改数组导致保存内容漂移", async () => {const h=handle(),bytes=Uint8Array.of(7);const saved=writeBrowserFile(h,bytes);bytes[0]=9;await saved;assert.deepEqual(h.calls,[7,'close'])});
test("外部重读改变对照字节导致漏检覆盖", async () => {const h=handle(2),expected=Uint8Array.of(1);const p=writeBrowserFile(h,'text',{expected});expected[0]=2;await assert.rejects(p,/changed on disk/i)});
test("原始二进制缓冲区对照被误报为磁盘变化", async () => {const h=handle();await writeBrowserFile(h,'text',{expected:Uint8Array.of(1).buffer});assert.equal(h.calls.at(-1),'close')});
test("桌面保存已提交却被底层文件占用提示掩盖", () => assert.equal(fileConflictKind('Save committed but requires review: file is in use'),'changed'));
test("目录变化被误归为不可恢复错误", () => assert.equal(fileConflictKind('Directory changed on disk; removal refused'),'changed'));
test("文件被其他程序锁定时不提供重试", () => assert.equal(fileConflictKind({code:'EBUSY'}),'busy'));
test("只读卷保存失败时未给出另存副本入口", () => assert.equal(fileConflictKind('Read-only file system (os error 30)'),'busy'));
test("写权限被撤回时未提供恢复选项", () => assert.equal(fileConflictKind(new DOMException('Permission denied','NotAllowedError')),'busy'));
test("桌面文件访问被拒绝时跳过只读处理", () => assert.equal(fileConflictKind('Access is denied. (os error 5)'),'busy'));
test("文件被替换且旧副本保留时漏掉冲突", () => assert.equal(fileConflictKind('Displaced file changed; retained for recovery'),'changed'));
