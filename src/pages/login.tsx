import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Button,
  FieldError,
  Form,
  Input,
  Label,
  TextField,
} from '@heroui/react';

import boxoraLogo from '@/assets/boxora-logo.svg';
import { useAuth } from '@/auth/auth-context';
import { getAppRole } from '@/types/auth';
import { getLoginErrorMessage } from '@/services/auth-service';

type LoginLocationState = {
  from?: string;
};

function getDestination(role: 'admin' | 'operator', requestedPath?: string) {
  const roleRoot = `/${role}`;

  return requestedPath === roleRoot || requestedPath?.startsWith(`${roleRoot}/`)
    ? requestedPath
    : roleRoot;
}

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isLoading, login, session } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submissionPending = useRef(false);
  const requestedPath = (location.state as LoginLocationState | null)?.from;

  useEffect(() => {
    if (isLoading || isSubmitting || error || !session) return;

    if (session.user.status !== 'Active') return;

    const appRole = getAppRole(session.user.role);

    if (appRole) {
      navigate(getDestination(appRole, requestedPath), { replace: true });
    }
  }, [error, isLoading, isSubmitting, navigate, requestedPath, session]);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (submissionPending.current || isLoading) return;

    submissionPending.current = true;
    setError('');
    setIsSubmitting(true);

    try {
      await login(username.trim(), password);
    } catch (submitError) {
      setError(getLoginErrorMessage(submitError));
    } finally {
      submissionPending.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10 text-foreground">
      <Form
        className="w-full max-w-[420px] rounded-[26px] border border-border bg-surface p-8 shadow-[var(--shadow-sheet)]"
        onSubmit={submit}
      >
        <div className="mb-8 text-center">
          <div className="flex items-center justify-center gap-3">
            <img alt="Boxora" className="h-10 w-10" src={boxoraLogo} />
            <p className="text-lg font-semibold tracking-tight text-foreground">
              Boxora
            </p>
          </div>
          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-foreground">
            Đăng nhập
          </h1>
          <p className="mt-2 text-sm text-muted">
            Nhập thông tin tài khoản để tiếp tục.
          </p>
        </div>
        <TextField
          isRequired
          isDisabled={isSubmitting}
          name="username"
          type="text"
          validate={(value) =>
            value ? undefined : 'Vui lòng nhập tên đăng nhập.'
          }
          value={username}
          onChange={setUsername}
        >
          <Label>Tên đăng nhập</Label>
          <Input placeholder="Nhập tên đăng nhập" />
          <FieldError />
        </TextField>
        <TextField
          isRequired
          className="mt-5"
          isDisabled={isSubmitting}
          name="password"
          type="password"
          validate={(value) => (value ? undefined : 'Vui lòng nhập mật khẩu.')}
          value={password}
          onChange={setPassword}
        >
          <Label>Mật khẩu</Label>
          <Input placeholder="Nhập mật khẩu" />
          <FieldError />
        </TextField>
        <div className="mt-3 text-right">
          <Link
            className="inline-flex min-h-11 items-center rounded text-sm text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
            to="/forgot-password"
          >
            Quên mật khẩu?
          </Link>
        </div>
        {error && (
          <p className="mt-4 text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <Button
          className="mt-7 w-full"
          isDisabled={isSubmitting}
          type="submit"
          variant="primary"
        >
          {isSubmitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
        </Button>
      </Form>
    </main>
  );
}
