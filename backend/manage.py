import os, sys
if __name__ == '__main__':
    if len(sys.argv) == 2 and sys.argv[1] == 'runserver':
        from config.port_config import load_ports
        backend_port = load_ports()['back_end_port']
        sys.argv.append(f'127.0.0.1:{backend_port}')
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
    from django.core.management import execute_from_command_line
    execute_from_command_line(sys.argv)
