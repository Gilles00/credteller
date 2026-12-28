#!/usr/bin/env python
"""Django's command line. On Vercel and by default it uses the production settings."""

import os
import sys

from django.core.management import execute_from_command_line

if __name__ == "__main__":
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "credteller.settings.prod")
    execute_from_command_line(sys.argv)
