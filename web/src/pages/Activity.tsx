import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity } from 'lucide-react';
import type { ActivityEntry } from '@shared/types';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { EmptyState, Loading, PageHeader, Select } from '../components/ui';
import { ActivityList } from '../components/common';

export function ActivityPage() {
  const { t } = useI18n();
  const [level, setLevel] = useState('');
  const [category, setCategory] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['activity', level, category],
    queryFn: () => api.get<ActivityEntry[]>(`/activity?limit=300&level=${level}&category=${category}`),
    refetchInterval: 30_000,
  });
  const cats = ['auth', 'users', 'settings', 'data', 'oto', 'whatsapp', 'report', 'scheduler'];
  return (
    <div>
      <PageHeader
        icon={<Activity className="size-5" />}
        title={t('Activity log', 'سجل النشاط')}
        description={t('What the app and its users did: syncs, reports, deliveries, changes and errors.', 'ما قام به التطبيق والمستخدمون: المزامنة، التقارير، الإرسال، التغييرات والأخطاء.')}
        actions={
          <>
            <Select value={level} onChange={(e) => setLevel(e.target.value)} className="w-40">
              <option value="">{t('All levels', 'كل المستويات')}</option>
              <option value="success">{t('Success', 'نجاح')}</option>
              <option value="info">{t('Info', 'معلومة')}</option>
              <option value="warn">{t('Warning', 'تحذير')}</option>
              <option value="error">{t('Error', 'خطأ')}</option>
            </Select>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} className="w-40">
              <option value="">{t('All categories', 'كل الفئات')}</option>
              {cats.map((c) => <option key={c}>{c}</option>)}
            </Select>
          </>
        }
      />
      <div className="card px-5">{isLoading ? <Loading /> : data?.length ? <ActivityList items={data} /> : <EmptyState icon={<Activity />} title={t('Nothing logged', 'لا يوجد سجل')} />}</div>
    </div>
  );
}
