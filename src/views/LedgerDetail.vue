<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { invoke } from "@tauri-apps/api/core";
import { getDb } from "../api/db";
import { isPreviewableImage } from "../api/ocr";
import { listInvoices, listVouchers, type Invoice, type Voucher } from "../api/invoices";
import { listPlanFiles, type PlanFile } from "../api/activities";
import ImagePreviewDialog from "../components/ImagePreviewDialog.vue";

// 总账里的活动详情：只读。已归档活动不走流水线、不做体检，只看归档结果与材料清单。
const route = useRoute();
const router = useRouter();
const activityId = route.params.id as string;

const activity = ref<any>(null);
const invoices = ref<Invoice[]>([]);
const vouchers = ref<Voucher[]>([]);
const planFiles = ref<PlanFile[]>([]);
const receipts = ref<any[]>([]);
const nonCardApplicable = ref(false);
const nonCardFiles = ref<string[]>([]);
const previewPath = ref<string | null>(null);

onMounted(load);

async function load() {
  const db = await getDb();
  const rows = await db.select("SELECT * FROM activities WHERE id = ?", [activityId]);
  if (rows.length === 0) { router.push("/ledger"); return; }
  activity.value = rows[0];
  invoices.value = await listInvoices(activityId);
  vouchers.value = await listVouchers(activityId);
  planFiles.value = await listPlanFiles(activityId);
  receipts.value = await db.select("SELECT * FROM receipts WHERE activity_id = ? ORDER BY rowid", [activityId]);
  const nc = await db.select("SELECT * FROM non_card WHERE activity_id = ?", [activityId]);
  if (nc.length > 0) {
    nonCardApplicable.value = !!nc[0].applicable;
    try { nonCardFiles.value = JSON.parse(nc[0].files || "[]"); } catch { nonCardFiles.value = []; }
  }
}

const money = (cent: number) => `¥${(cent / 100).toFixed(2)}`;
const fileName = (p: string) => p.split(/[\\/]/).pop() || p;

const invoiceTotal = computed(() => invoices.value.reduce((s, i) => s + i.amountCent, 0));
const expenseVouchers = computed(() => vouchers.value.filter((v) => !v.isRefund));
const refundVouchers = computed(() => vouchers.value.filter((v) => v.isRefund));
const voucherTotal = computed(() => expenseVouchers.value.reduce((s, v) => s + v.amountCent, 0));
const refundTotal = computed(() => refundVouchers.value.reduce((s, v) => s + v.amountCent, 0));
const netPaid = computed(() => voucherTotal.value - refundTotal.value);
const receiptFiles = computed(() => receipts.value.filter((r) => r.type === "receipt"));
const acceptanceFiles = computed(() => receipts.value.filter((r) => r.type === "acceptance"));

function openFile(path: string) {
  if (isPreviewableImage(path)) previewPath.value = path;
  else openWithSystem(path);
}
async function openWithSystem(path: string) {
  try {
    await invoke("open_file", { path });
  } catch (e: any) {
    alert(`打开失败：${e?.message || e}`);
  }
}
async function openArchiveFolder() {
  if (!activity.value?.archive_path) return;
  await openWithSystem(activity.value.archive_path);
}
</script>

<template>
  <div class="flex flex-col h-full p-6">
    <div class="flex items-center gap-3 mb-4">
      <button @click="router.push('/ledger')" class="text-gray-500 hover:text-gray-700">← 返回总账</button>
      <h1 class="text-xl font-bold">{{ activity?.name || "加载中..." }}</h1>
      <span class="text-xs bg-gray-200 text-gray-600 px-2 py-0.5 rounded">已归档</span>
    </div>

    <div v-if="!activity" class="text-gray-400">加载中...</div>
    <div v-else class="flex-1 overflow-auto min-h-0 space-y-4">
      <!-- 归档结论 -->
      <div class="bg-white rounded shadow p-5">
        <div class="text-sm text-gray-500 mb-3">归档信息（只读历史记录，不再走报账流程）</div>
        <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <div class="text-xs text-gray-500">活动日期</div>
            <div class="text-lg font-semibold mt-1">{{ activity.date }}</div>
          </div>
          <div>
            <div class="text-xs text-gray-500">实际支出（净支付）</div>
            <div class="text-lg font-semibold mt-1 text-red-600">{{ money(activity.actual_cost || 0) }}</div>
          </div>
          <div>
            <div class="text-xs text-gray-500">发票合计</div>
            <div class="text-lg font-semibold mt-1">{{ money(invoiceTotal) }}（{{ invoices.length }} 张）</div>
          </div>
          <div>
            <div class="text-xs text-gray-500">凭证支出 / 退款</div>
            <div class="text-lg font-semibold mt-1">{{ money(voucherTotal) }} / {{ money(refundTotal) }}</div>
          </div>
        </div>
        <div v-if="netPaid !== (activity.actual_cost || 0)" class="mt-3 text-xs text-amber-600">
          按现有凭证计算净支付为 {{ money(netPaid) }}，与归档时的实际支出不一致（归档后材料有增删）。
        </div>
      </div>

      <!-- 归档目录 -->
      <div class="bg-white rounded shadow p-5">
        <div class="text-sm text-gray-500 mb-2">归档材料目录</div>
        <div v-if="activity.archive_path" class="flex items-center gap-3">
          <span class="text-sm break-all">{{ activity.archive_path }}</span>
          <button @click="openArchiveFolder" class="shrink-0 px-3 py-1 border rounded text-sm">📂 打开文件夹</button>
        </div>
        <div v-else class="text-sm text-gray-400">这条记录没有归档目录（可能是旧版本归档的）。</div>
      </div>

      <!-- 材料清单（只读） -->
      <div class="bg-white rounded shadow p-5 space-y-4">
        <div class="text-sm text-gray-500">当时提交的材料（只读）</div>

        <div>
          <div class="font-semibold mb-1">活动策划（{{ planFiles.length }} 份）</div>
          <div v-if="planFiles.length === 0" class="text-sm text-gray-400">无</div>
          <ul v-else class="space-y-1">
            <li v-for="f in planFiles" :key="f.id" class="flex items-center justify-between bg-gray-50 px-3 py-1.5 rounded">
              <span class="text-sm truncate">{{ fileName(f.filePath) }}</span>
              <button @click="openFile(f.filePath)" class="text-blue-600 text-sm shrink-0 ml-3">查看</button>
            </li>
          </ul>
        </div>

        <div>
          <div class="font-semibold mb-1">发票（{{ invoices.length }} 张，共 {{ money(invoiceTotal) }}）</div>
          <div v-if="invoices.length === 0" class="text-sm text-gray-400">无</div>
          <ul v-else class="space-y-1">
            <li v-for="inv in invoices" :key="inv.id" class="flex items-center justify-between bg-gray-50 px-3 py-1.5 rounded">
              <span class="text-sm truncate">{{ inv.itemName || "物品" }} · {{ money(inv.amountCent) }} — {{ fileName(inv.filePath) }}</span>
              <button @click="openFile(inv.filePath)" class="text-blue-600 text-sm shrink-0 ml-3">查看</button>
            </li>
          </ul>
        </div>

        <div>
          <div class="font-semibold mb-1">消费凭证（{{ expenseVouchers.length }} 张，支出 {{ money(voucherTotal) }}；退款 {{ refundVouchers.length }} 张，{{ money(refundTotal) }}）</div>
          <div v-if="vouchers.length === 0" class="text-sm text-gray-400">无</div>
          <ul v-else class="space-y-1">
            <li v-for="v in vouchers" :key="v.id" class="flex items-center justify-between bg-gray-50 px-3 py-1.5 rounded">
              <span class="text-sm truncate">
                {{ v.isRefund ? "退款" : "消费" }} {{ money(v.amountCent) }}
                <span v-if="v.paidAt"> · {{ v.paidAt.replace("T", " ") }}</span>
                — {{ fileName(v.filePath) }}
              </span>
              <button @click="openFile(v.filePath)" class="text-blue-600 text-sm shrink-0 ml-3">查看</button>
            </li>
          </ul>
        </div>

        <div>
          <div class="font-semibold mb-1">领取表（{{ receiptFiles.length }} 张）</div>
          <div v-if="receiptFiles.length === 0" class="text-sm text-gray-400">无</div>
          <ul v-else class="space-y-1">
            <li v-for="(r, i) in receiptFiles" :key="r.id" class="flex items-center justify-between bg-gray-50 px-3 py-1.5 rounded">
              <span class="text-sm truncate">领取表{{ i + 1 }} — {{ fileName(r.file_path) }}</span>
              <button @click="openFile(r.file_path)" class="text-blue-600 text-sm shrink-0 ml-3">查看</button>
            </li>
          </ul>
        </div>

        <div>
          <div class="font-semibold mb-1">验收单（{{ acceptanceFiles.length }} 份）</div>
          <div v-if="acceptanceFiles.length === 0" class="text-sm text-gray-400">无</div>
          <ul v-else class="space-y-1">
            <li v-for="r in acceptanceFiles" :key="r.id" class="flex items-center justify-between bg-gray-50 px-3 py-1.5 rounded">
              <span class="text-sm truncate">{{ fileName(r.file_path) }}</span>
              <button @click="openFile(r.file_path)" class="text-blue-600 text-sm shrink-0 ml-3">查看</button>
            </li>
          </ul>
        </div>

        <div>
          <div class="font-semibold mb-1">非公务卡审批表（{{ nonCardApplicable ? nonCardFiles.length + " 份" : "不适用" }}）</div>
          <div v-if="!nonCardApplicable || nonCardFiles.length === 0" class="text-sm text-gray-400">无</div>
          <ul v-else class="space-y-1">
            <li v-for="(f, i) in nonCardFiles" :key="i" class="flex items-center justify-between bg-gray-50 px-3 py-1.5 rounded">
              <span class="text-sm truncate">{{ fileName(f) }}</span>
              <button @click="openFile(f)" class="text-blue-600 text-sm shrink-0 ml-3">查看</button>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <ImagePreviewDialog v-if="previewPath" :file-path="previewPath" @close="previewPath = null" />
  </div>
</template>
