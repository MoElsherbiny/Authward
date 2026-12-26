// The Angular runtime needs the compiler for TestBed's JIT modules.
import '@angular/compiler'
import { NgModule, provideZonelessChangeDetection } from '@angular/core'
import { getTestBed } from '@angular/core/testing'
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing'

// Angular 20 expects Zone.js unless told otherwise. Later versions do without it by default.
class Zoneless {}
NgModule({ providers: [provideZonelessChangeDetection()] })(Zoneless)

getTestBed().initTestEnvironment([BrowserTestingModule, Zoneless], platformBrowserTesting())
