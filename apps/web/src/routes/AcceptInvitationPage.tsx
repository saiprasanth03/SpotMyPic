import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { acceptInvitationSchema, type AcceptInvitationInput } from '@spotmypic/validation';
import { ApiClientError } from '@spotmypic/sdk';
import { Button, Card, Input } from '@spotmypic/ui';
import { useAuth } from '../hooks/useAuth';
import { useBranding } from '../hooks/useBranding';

export function AcceptInvitationPage() {
  const { t } = useTranslation();
  const branding = useBranding();
  const { acceptInvitation } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const initialToken = searchParams.get('token') || '';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AcceptInvitationInput>({
    resolver: zodResolver(acceptInvitationSchema),
    defaultValues: {
      token: initialToken,
    },
  });

  const onSubmit = async (data: AcceptInvitationInput) => {
    setErrorMsg(null);
    try {
      await acceptInvitation(data);
      navigate('/studio', { replace: true });
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Unable to accept invitation');
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 dark:bg-slate-950">
      <Card className="w-full max-w-md p-8">
        <div className="mb-6 flex items-center gap-3">
          <span
            className="h-10 w-10 shrink-0"
            dangerouslySetInnerHTML={{ __html: branding.logoSvg }}
          />
          <div>
            <h1 className="text-xl font-bold">{branding.platformName}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">{branding.tagline}</p>
          </div>
        </div>

        <h2 className="text-lg font-semibold">{t('inviteAccept.title')}</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {t('inviteAccept.subtitle')}
        </p>

        {errorMsg && (
          <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <Input
            label={t('inviteAccept.token')}
            placeholder="Paste invitation token"
            error={errors.token?.message}
            {...register('token')}
          />
          <Input
            label={t('inviteAccept.name')}
            placeholder="Optional display name"
            error={errors.name?.message}
            {...register('name')}
          />
          <Input
            label={t('inviteAccept.phone')}
            placeholder="+919876543210"
            error={errors.phone?.message}
            {...register('phone')}
          />
          <Input
            label={t('inviteAccept.password')}
            type="password"
            placeholder="Minimum 10 characters"
            error={errors.password?.message}
            {...register('password')}
          />
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? t('inviteAccept.submitting') : t('inviteAccept.submit')}
          </Button>
        </form>

        <div className="mt-5 text-center">
          <Link
            to="/login"
            className="text-xs font-medium text-slate-600 hover:underline dark:text-slate-400"
          >
            {t('inviteAccept.backToLogin')}
          </Link>
        </div>
      </Card>
    </div>
  );
}
