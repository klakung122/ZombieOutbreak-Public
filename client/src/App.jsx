import { useState } from 'react'
import reactLogo from './assets/react.svg'
import viteLogo from '/vite.svg'
import './styles/App.css'
import Header from './components/header/Header'
import { Outlet, BrowserRouter, Routes, Route } from "react-router-dom"
import ReactDOM from 'react-dom/client'
import Home from './pages/Home'
import Play from './pages/Play'
import GameGuide from './pages/GameGuide'

function Shell() {
  return (
    <>
      <Header />
      <main className='container'>
        <Outlet />
      </main>
    </>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<Home />} />
          <Route path='/guide' element={<GameGuide />} />
          <Route path='/:token' element={<Play />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
