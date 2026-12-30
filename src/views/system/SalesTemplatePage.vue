<template>
  <div class="page-container sales-template-page">
    <div class="page-head card-section">
      <div>
        <h2>销售单模板</h2>
        <p class="sub">自定义销售单图片的纸张比例、抬头、表格列、底部地址/收款账号与签收栏，保存后立即应用于订单详情页的电子单据图片。</p>
      </div>
    </div>
    <SalesNoteTemplateEditor />
  </div>
</template>

<script setup lang="ts">
import SalesNoteTemplateEditor from '@/components/SalesNoteTemplateEditor.vue'
</script>

<style scoped>
.sales-template-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.page-head h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}
.sub {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--text-2, #64748b);
}
</style>
