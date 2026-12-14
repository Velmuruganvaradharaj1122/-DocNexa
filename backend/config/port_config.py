from pathlib import Path


PORT_CONFIG_PATH = Path(__file__).resolve().parents[2] / 'port.config'


def load_ports():
    ports = {}
    for line in PORT_CONFIG_PATH.read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        key, separator, value = line.partition('=')
        if not separator:
            raise ValueError(f'Invalid line in {PORT_CONFIG_PATH}: {line}')
        key = key.strip()
        if key in ports:
            raise ValueError(f'Duplicate {key} entry in {PORT_CONFIG_PATH}.')
        try:
            port = int(value.strip())
        except ValueError as exc:
            raise ValueError(f'{key} in {PORT_CONFIG_PATH} must be a port number.') from exc
        if not 1 <= port <= 65535:
            raise ValueError(f'{key} in {PORT_CONFIG_PATH} must be between 1 and 65535.')
        ports[key] = port

    required = {'front_end_port', 'back_end_port'}
    missing = required.difference(ports)
    if missing:
        raise ValueError(f'Missing {", ".join(sorted(missing))} in {PORT_CONFIG_PATH}.')
    return ports
