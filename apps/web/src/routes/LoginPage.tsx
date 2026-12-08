import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { loginSchema, type LoginInput } from '@spotmypic/validation';
import { Button, Card, Input } from '@spotmypic/ui';
import { ApiClientError } from '@spotmypic/sdk';
import { useAuth } from '../hooks/useAuth';
import { useBranding } from '../hooks/useBranding';

export function LoginPage() {
  const { t } = useTranslation();
  const branding = useBranding();
  const { login } = useAuth();
  const navigate = useNavigate();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginInput) => {
    setErrorMsg(null);
    try {
      const actor = await login({
        email: data.email,
        password: data.password,
        studioSlug: data.studioSlug ? data.studioSlug : undefined,
      });
      navigate(actor.actorType === 'platform_admin' ? '/admin' : '/studio', { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'API_UNREACHABLE' || err.status === 0 || err.status >= 502) {
          setErrorMsg(t('auth.serverUnreachable'));
        } else {
          setErrorMsg(err.message);
        }
      } else {
        setErrorMsg(t('auth.serverUnreachable'));
      }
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

        <h2 className="text-lg font-semibold">{t('auth.title')}</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{t('auth.subtitle')}</p>

        {errorMsg && (
          <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <Input
            label={t('auth.email')}
            type="email"
            autoComplete="email"
            error={errors.email?.message}
            {...register('email')}
          />
          <Input
            label={t('auth.password')}
            type="password"
            autoComplete="current-password"
            error={errors.password?.message}
            {...register('password')}
          />
          <Input
            label={t('auth.studioSlug')}
            placeholder="optional-studio-slug"
            error={errors.studioSlug?.message}
            {...register('studioSlug')}
          />
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? t('auth.submitting') : t('auth.submit')}
          </Button>
        </form>

        <div className="mt-5 text-center">
          <Link
            to="/accept-invitation"
            className="text-xs font-medium text-amber-700 hover:underline dark:text-amber-400"
          >
            {t('auth.acceptInviteLink')}
          </Link>
        </div>
      </Card>
    </div>
  );
}
