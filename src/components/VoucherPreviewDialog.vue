<script setup lang="ts">
import { ref, onMounted } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { readImageDataUrl, isPreviewableImage } from "../api/ocr";

// Step4 凭证查看：左侧原图核对，右侧直接改金额/付款时间/退款（不做识别）
const props = defineProps<{
  filePath: string;
  amountCent: number;
  paidAt: string;
  isRefund: boolean;
}>();

const emit = defineEmits<{
  save: [amountYuan: number, paidAt: string, isRefund: boolean];
  cancel: [];
}>();

const fileName = props.filePath.split(/[\\/]/).pop() || props.filePath;
const isImage = isPreviewableImage(props.filePath);
const url = ref("");
const error = ref("");
const amountInput = ref(props.amountCent ? (props.amountCent / 100).toFixed(2) : "");
const paidAtInput = ref(props.paidAt || "");
const refundInput = ref(props.isRefund);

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

function submit() {
  const n = Number(amountInput.value);
  emit("save", Number.isFinite(n) && n > 0 ? n : 0, paidAtInput.value, refundInput.value);
}

async function openWithSystem() {
  try {
    await invoke("open_file", { path: props.filePath });
  } catch (e: any) {
    alert(`打开失败：${e?.message || e}`);
  }
}
</script>

<template>
  <div class="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
    <div class="bg-white rounded-lg shadow-xl w-full max-w-5xl max-h-[92vh] flex flex-col">
      <div class="px-5 py-3 border-b">
        <h3 class="font-bold">查看凭证</h3>
        <p class="text-xs text-gray-500 mt-1 truncate" :title="filePath">{{ fileName }}</p>
      </div>

      <div class="p-5 overflow-auto flex-1">
        <div class="grid grid-cols-1 md:grid-cols-3 gap-5">
          <!-- 原图 -->
          <div class="md:col-span-2">
            <div class="text-xs text-gray-500 mb-1">原图（核对金额、付款时间）</div>
            <div class="border rounded overflow-hidden bg-gray-50 flex items-center justify-center min-h-[200px]">
              <img v-if="url" :src="url" class="block max-w-full max-h-[70vh] object-contain" />
              <div v-else-if="error" class="text-sm text-red-600 p-4 text-center">{{ error }}</div>
              <div v-else class="text-sm text-gray-400">图片加载中...</div>
            </div>
          </div>

          <!-- 右侧填写 -->
          <div class="space-y-3">
            <label class="block">
              <span class="text-xs text-gray-500">金额（元）</span>
              <input v-model="amountInput" type="number" step="0.01" placeholder="0.00" class="mt-1 block w-full border rounded px-3 py-2 text-lg font-mono" />
            </label>

            <label class="block">
              <span class="text-xs text-gray-500">付款时间（可选，金额相同时用于区分）</span>
              <input v-model="paidAtInput" type="datetime-local" class="mt-1 block w-full border rounded px-3 py-2 text-sm" />
            </label>

            <label class="flex items-center gap-2 border rounded p-3 bg-white cursor-pointer">
              <input type="checkbox" v-model="refundInput" class="w-4 h-4" />
              <span class="text-sm">这是退款凭证</span>
            </label>

            <div class="text-xs text-gray-400">
              保存后即写入本条凭证；退款凭证只计入退款，不计入支出。
            </div>
          </div>
        </div>
      </div>

      <div class="px-5 py-3 border-t flex justify-between gap-2">
        <button @click="openWithSystem" class="px-4 py-2 border rounded text-sm">用系统程序打开</button>
        <div class="flex gap-2">
          <button @click="emit('cancel')" class="px-4 py-2 border rounded">取消</button>
          <button @click="submit" class="px-4 py-2 bg-blue-600 text-white rounded">保存</button>
        </div>
      </div>
    </div>
  </div>
</template>
