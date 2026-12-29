# -*- coding: utf-8 -*-
'''
new Env('线报任务');
42 8 * * * jd_xbrw.py
版本：20261229
'''
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)) or '.')
from _boot import run
run(__file__)
