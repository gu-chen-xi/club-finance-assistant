<script setup lang="ts">
import { ref, onMounted } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { readImageDataUrl, isPreviewableImage } from "../api/ocr";

// 软件内图片预览（不做任何识别），用于核对凭证/发票内容，免得去文件资源管理器里翻
const props = defineProps<{ filePath: string }>();
const emit = defineEmits<{ close: [] }>();

const fileName = props.filePath.split(/[\\/]/).pop() || props.filePath;
const isImage = isPreviewableImage(props.filePath);
const url = ref("");
const error = ref("");
const actualSize = ref(false);

onMounted(async () => {
  if (!isImage) {
    error.value = "该格式不能在软件内预览，可用系统程序打开。";
    return;
  }
  try {
    url.value = await readImageDataUrl(props.filePath);
  } catch (e: any) {
    error.value = `图片加载失败：${e?.message || e}`;
  }
});

async function openWithSystem() {
  try {
    await invoke("open_file", { path: props.filePath });
  } catch (e: any) {
    alert(`打开失败：${e?.message || e}`);
  }
}
</script>

<template>
  <div class="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" @click.self="emit('close')">
    <div class="bg-white rounded-lg shadow-xl w-full max-w-5xl max-h-[92vh] flex flex-col">
      <div class="px-5 py-3 border-b flex items-center justify-between gap-3">
        <div class="min-w-0">
          <h3 class="font-bold">查看图片</h3>
          <p class="text-xs text-gray-500 mt-1 truncate" :title="filePath">{{ fileName }}</p>
        </div>
        <button
          v-if="isImage"
          @click="actualSize = !actualSize"
          class="shrink-0 px-3 py-1 border rounded text-xs"
        >{{ actualSize ? "适应窗口" : "原始大小" }}</button>
      </div>

      <div class="flex-1 overflow-auto p-4 bg-gray-100 flex items-center justify-center min-h-[240px]">
        <img v-if="url" :src="url" :class="actualSize ? 'max-w-none max-h-none cursor-zoom-out' : 'max-w-full max-h-[72vh] object-contain cursor-zoom-in'" @click="actualSize = !actualSize" />
        <div v-else-if="error" class="text-sm text-red-600 text-center">{{ error }}</div>
        <div v-else class="text-sm text-gray-400">图片加载中...</div>
      </div>

      <div class="px-5 py-3 border-t flex justify-end gap-2">
        <button @click="openWithSystem" class="px-4 py-2 border rounded text-sm">用系统程序打开</button>
        <button @click="emit('close')" class="px-4 py-2 bg-blue-600 text-white rounded text-sm">关闭</button>
      </div>
    </div>
  </div>
</template>
