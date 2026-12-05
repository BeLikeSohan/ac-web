import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AuthShell } from '../components/AuthShell';
import { Field } from '../components/Field';
import { useAuth } from '../context/AuthContext';
import { signupSchema, type SignupValues } from '../lib/schemas';

export function SignupPage() {
  const { signup, token, loading } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupValues>({ resolver: zodResolver(signupSchema) });

  if (!loading && token) return <Navigate to="/app" replace />;

  const onSubmit = async (v: SignupValues) => {
    setServerError(null);
    try {
      await signup(v.name, v.email, v.password);
      // New merchants go through guided setup before the dashboard.
      navigate('/onboarding', { replace: true });
    } catch (e) {
      setServerError(e instanceof Error ? e.message : 'Something went wrong');
    }
  };

  return (
    <AuthShell title="Create your account" subtitle="It only takes a minute.">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {serverError && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
            {serverError}
          </div>
        )}
        <Field label="Your name" autoComplete="name" registration={register('name')} error={errors.name?.message} />
        <Field label="Email" type="email" autoComplete="email" registration={register('email')} error={errors.email?.message} />
        <Field
          label="Password (at least 8 characters)"
          type="password"
          autoComplete="new-password"
          registration={register('password')}
          error={errors.password?.message}
        />
        <button type="submit" className="btn-primary w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Creating account…' : 'Sign up'}
        </button>
      </form>
      <p className="mt-8 text-center text-sm text-slate-500">
        Already have an account?{' '}
        <Link to="/login" className="link">
          Log in
        </Link>
      </p>
    </AuthShell>
  );
}
